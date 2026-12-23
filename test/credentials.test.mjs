import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  credentialForRealm,
  credentialIdForRealm,
  credentialRecordKey,
  deleteRealmCredential,
  listRealmCredentials,
  normalizeRealm,
  resolveCredentialForRealm,
  saveRealmCredential,
} from '../lib/credentials.js'
import { buildCredentialHelperEnv, credentialEnvForRemote } from '../lib/git.js'
import { handleRpc, RPC_PATH } from '../lib/index.js'

function makeCredentialService() {
  const records = new Map()
  return {
    records,
    async listRecords() {
      return [...records].map(([key, record]) => ({ key, kind: record.kind }))
    },
    async readRecord(key) {
      return records.get(key)
    },
    async modifyRecord(key, mutate) {
      const current = records.get(key)
      const next = await mutate(current)
      if (next !== undefined) records.set(key, next)
      return next ?? current
    },
    async deleteRecord(key) {
      records.delete(key)
    },
  }
}

test('normalizeRealm accepts hosts and origins, canonicalising case and default ports', () => {
  assert.equal(normalizeRealm(' GitHub.com '), 'github.com')
  assert.equal(normalizeRealm('github.com/'), 'github.com')
  assert.equal(normalizeRealm('https://github.com'), 'github.com')
  assert.equal(normalizeRealm('https://github.com:443/'), 'github.com')
  assert.equal(normalizeRealm('https://git.example.com:8443/'), 'git.example.com:8443')
  for (const bad of [
    '', 'https://github.com/org/repo', 'https://user:pass@github.com',
    'ssh://git@github.com', 'ftp://example.com', 'http://localhost:3000', 'github.com/foo',
    'git@github.com:org/repo', 'example.com?x', 'a b', 'example.com\n',
  ]) {
    assert.throws(() => normalizeRealm(bad), (error) => error.code === 'invalid-realm', bad)
  }
})

test('named credentials live in DSH records, update without a new secret, and never list secrets', async () => {
  const service = makeCredentialService()
  const saved = await saveRealmCredential(service, {
    label: ' Work GitHub ', realm: 'https://GitHub.com/', username: ' alice ', secret: 'token-1',
  })
  const id = saved.id
  assert.equal(id.startsWith('cred-'), true)
  assert.deepEqual(saved, { id, label: 'Work GitHub', realm: 'github.com', username: 'alice', hasSecret: true })
  assert.equal(credentialRecordKey(id), 'dsh-git-tools/' + id)
  const stored = service.records.get('dsh-git-tools/' + id)
  assert.equal(stored.kind, 'grant')
  assert.deepEqual(stored.payload, {
    version: 2, label: 'Work GitHub', realm: 'github.com', username: 'alice', secret: 'token-1',
  })

  const listed = await listRealmCredentials(service)
  assert.deepEqual(listed, {
    supported: true,
    items: [{ id, label: 'Work GitHub', realm: 'github.com', username: 'alice', hasSecret: true }],
  })
  assert.equal(JSON.stringify(listed).includes('token-1'), false)

  await saveRealmCredential(service, { id, label: '', realm: 'github.com', username: 'bob', secret: '' })
  assert.deepEqual(await credentialForRealm(service, 'github.com'), { username: 'bob', secret: 'token-1' })
  assert.equal(JSON.stringify(await listRealmCredentials(service)).includes('token-1'), false)
  assert.equal((await listRealmCredentials(service)).items[0].label, '')

  await assert.rejects(
    () => saveRealmCredential(service, { realm: 'gitlab.example.com', username: 'bob', secret: '' }),
    (error) => error.code === 'invalid-secret',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { realm: 'github.com', username: 'bob', secret: 'bad\nsecret' }),
    (error) => error.code === 'invalid-secret',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { realm: 'github.com', username: 'bob', secret: 'bad\u0085secret' }),
    (error) => error.code === 'invalid-secret',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { realm: 'github.com', username: 'bad\u0085name', secret: 'x' }),
    (error) => error.code === 'invalid-username',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { realm: 'github.com', username: 'bob', secret: 'x', label: 'bad\nname' }),
    (error) => error.code === 'invalid-label',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { id, realm: 'gitlab.example.com', username: 'bob', secret: '' }),
    (error) => error.code === 'realm-mismatch',
  )
  await assert.rejects(
    () => saveRealmCredential(service, { id: 'cred-00000000000000000000', realm: 'github.com', username: 'bob', secret: 'x' }),
    (error) => error.code === 'credential-not-found',
  )

  await deleteRealmCredential(service, id)
  assert.deepEqual(await listRealmCredentials(service), { supported: true, items: [] })
  assert.equal(await credentialForRealm(service, 'github.com'), undefined)
  await assert.rejects(() => deleteRealmCredential(service, '../escape'), (error) => error.code === 'bad-input')
})

test('credential listing ignores foreign or corrupt records and reports an unavailable store', async () => {
  const service = makeCredentialService()
  service.records.set('other-plugin/realm-aaaaaaaaaaaaaaaaaaaa', { kind: 'grant', payload: {} })
  service.records.set('dsh-git-tools/realm-bbbbbbbbbbbbbbbbbbbb', { kind: 'api-key', key: 'x' })
  service.records.set('dsh-git-tools/realm-cccccccccccccccccccc', {
    kind: 'grant', payload: { version: 1, realm: 'github.com', username: 'x', secret: 's' },
  })
  assert.deepEqual(await listRealmCredentials(service), { supported: true, items: [] })
  assert.deepEqual(await listRealmCredentials(undefined), { supported: false, items: [] })
  await assert.rejects(() => saveRealmCredential(undefined, { realm: 'github.com', username: 'a', secret: 'b' }),
    (error) => error.code === 'credentials-unavailable')
})

test('multiple credentials may share one realm and selection follows override, default, then a unique match', async () => {
  const service = makeCredentialService()
  const first = await saveRealmCredential(service, {
    label: 'Personal', realm: 'github.com', username: 'alice', secret: 'token-a',
  })
  const second = await saveRealmCredential(service, {
    label: 'Work', realm: 'github.com', username: 'alice-work', secret: 'token-b',
  })
  const otherHost = await saveRealmCredential(service, {
    label: 'GitLab', realm: 'gitlab.example.com', username: 'alice', secret: 'token-c',
  })
  assert.notEqual(first.id, second.id)
  assert.equal((await listRealmCredentials(service)).items.filter((item) => item.realm === 'github.com').length, 2)
  // Ambiguous without a default or project override: never guess a token.
  assert.equal(await credentialForRealm(service, 'github.com'), undefined)
  assert.equal(await resolveCredentialForRealm(service, 'github.com', {}), undefined)
  assert.deepEqual(
    await resolveCredentialForRealm(service, 'github.com', { defaultCredentialId: second.id }),
    { username: 'alice-work', secret: 'token-b' },
  )
  assert.deepEqual(
    await resolveCredentialForRealm(service, 'github.com', { override: first.id, defaultCredentialId: second.id }),
    { username: 'alice', secret: 'token-a' },
  )
  assert.equal(await resolveCredentialForRealm(service, 'github.com', { override: 'none', defaultCredentialId: second.id }), undefined)
  // A credential for another realm is never selected for github.com.
  assert.equal(await resolveCredentialForRealm(service, 'github.com', { override: otherHost.id }), undefined)
  assert.deepEqual(await resolveCredentialForRealm(service, 'github.com', { override: 'cred-00000000000000000000' }), undefined)
  // Only one credential for gitlab.example.com: automatic fallback works.
  assert.deepEqual(await resolveCredentialForRealm(service, 'gitlab.example.com', {}), { username: 'alice', secret: 'token-c' })
})

test('legacy realm records remain readable, editable in place, and still imported into the new listing', async () => {
  const service = makeCredentialService()
  const legacyId = credentialIdForRealm('github.com')
  service.records.set('dsh-git-tools/' + legacyId, {
    kind: 'grant',
    payload: { version: 1, realm: 'github.com', username: 'legacy', secret: 'old-secret' },
  })
  assert.deepEqual(await listRealmCredentials(service), {
    supported: true,
    items: [{ id: legacyId, label: '', realm: 'github.com', username: 'legacy', hasSecret: true }],
  })
  assert.deepEqual(await credentialForRealm(service, 'github.com'), { username: 'legacy', secret: 'old-secret' })
  const updated = await saveRealmCredential(service, {
    id: legacyId, label: 'Imported', realm: 'github.com', username: 'legacy', secret: '',
  })
  assert.equal(updated.id, legacyId)
  assert.deepEqual(await credentialForRealm(service, 'github.com'), { username: 'legacy', secret: 'old-secret' })
  assert.equal((await listRealmCredentials(service)).items[0].label, 'Imported')
})

test('the scoped credential helper returns credentials only to the matching host', () => {
  const env = buildCredentialHelperEnv('example.com', { username: 'alice', secret: 's3cr3t' })
  assert.equal(env.DSH_GIT_REALM, 'example.com')
  assert.equal(env.GIT_CONFIG_COUNT, '2')
  assert.equal(env.GIT_CONFIG_VALUE_0, '')
  assert.equal(buildCredentialHelperEnv('example.com', { username: '', secret: 'x' }), null)
  assert.equal(buildCredentialHelperEnv('example.com', { username: 'x', secret: 'bad\n' }), null)

  const childEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env }
  for (const key of Object.keys(childEnv)) {
    if (/^GIT_CONFIG_(COUNT|KEY|VALUE)/.test(key)
      && !['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1'].includes(key)) {
      delete childEnv[key]
    }
    if (key === 'GIT_ASKPASS' || key === 'SSH_ASKPASS') delete childEnv[key]
  }
  const fill = (host, protocol = 'https') => spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=' + protocol + '\nhost=' + host + '\n\n',
    env: childEnv,
    encoding: 'utf8',
    windowsHide: true,
  })
  const matched = fill('example.com')
  assert.equal(matched.status, 0)
  assert.match(matched.stdout, /username=alice/)
  assert.match(matched.stdout, /password=s3cr3t/)
  const explicitDefaultPort = spawnSync('git', ['credential', 'fill'], {
    input: 'url=https://example.com:443/x\n\n',
    env: childEnv,
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(explicitDefaultPort.status, 0)
  assert.match(explicitDefaultPort.stdout, /password=s3cr3t/)
  const mismatched = fill('evil.example')
  assert.notEqual(mismatched.status, 0)
  assert.equal(mismatched.stdout.includes('s3cr3t'), false)
  assert.equal((mismatched.stdout + mismatched.stderr).includes('alice'), false)
  const plainHttp = fill('example.com', 'http')
  assert.notEqual(plainHttp.status, 0)
  assert.equal(plainHttp.stdout.includes('s3cr3t'), false)
})

test('credentialEnvForRemote matches fetch and push URLs separately and only for HTTPS', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-cred-'))
  try {
    execFileSync('git', ['init', '-q', root], { windowsHide: true })
    execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/example/repo.git'], { windowsHide: true })
    const lookup = async (realm) => (realm === 'github.com' ? { username: 'alice', secret: 's3cr3t' } : undefined)
    const fetchEnv = await credentialEnvForRemote(root, 'origin', 'fetch', lookup)
    assert.equal(fetchEnv.DSH_GIT_REALM, 'github.com')
    assert.equal(fetchEnv.DSH_GIT_USERNAME, 'alice')
    await assert.rejects(
      () => credentialEnvForRemote(root, 'origin', 'fetch', async () => { throw new Error('store offline') }),
      (error) => error.code === 'credentials-failed',
    )
    execFileSync('git', ['-C', root, 'remote', 'set-url', '--push', 'origin', 'ssh://git@github.com/example/repo.git'], { windowsHide: true })
    assert.equal(await credentialEnvForRemote(root, 'origin', 'push', lookup), null)
    assert.ok(await credentialEnvForRemote(root, 'origin', 'fetch', lookup))
    execFileSync('git', ['-C', root, 'remote', 'set-url', 'origin', 'http://github.com/example/repo.git'], { windowsHide: true })
    assert.equal(await credentialEnvForRemote(root, 'origin', 'fetch', lookup), null)
    assert.equal(await credentialEnvForRemote(root, 'origin', 'fetch', undefined), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function makeRequest(body) {
  const req = Readable.from([Buffer.from(body, 'utf8')])
  req.method = 'POST'
  req.url = RPC_PATH
  req.headers = { 'content-type': 'application/json' }
  return req
}

function makeResponse() {
  return {
    statusCode: 0, headers: {}, headersSent: false, body: '', ended: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; this.headersSent = true },
    end(chunk) { this.ended = true; this.body = chunk === undefined ? '' : String(chunk) },
  }
}

async function callRpc(ctx, payload) {
  const res = makeResponse()
  await handleRpc(ctx, makeRequest(JSON.stringify(payload)), res)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}

test('credential RPC operations work without a Session and never return the secret', async () => {
  const service = makeCredentialService()
  const ctx = {
    webServer: { register() { return () => {} } },
    effect(fn) { return fn() },
    get(name) { return name === 'credentials' ? service : undefined },
  }
  const empty = await callRpc(ctx, { op: 'credentialList' })
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body, { ok: true, value: { supported: true, items: [] } })

  const saved = await callRpc(ctx, {
    op: 'credentialSave', realm: 'https://github.com/', username: 'alice', secret: 'token-rpc',
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(saved.body.value.realm, 'github.com')
  assert.equal(JSON.stringify(saved.body).includes('token-rpc'), false)

  const listed = await callRpc(ctx, { op: 'credentialList' })
  assert.equal(listed.body.value.items.length, 1)
  assert.equal(JSON.stringify(listed.body).includes('token-rpc'), false)

  const bad = await callRpc(ctx, { op: 'credentialSave', realm: 'https://github.com/org/repo', username: 'a', secret: 'b' })
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.error.code, 'invalid-realm')

  const removed = await callRpc(ctx, { op: 'credentialDelete', id: saved.body.value.id })
  assert.equal(removed.body.ok, true)
  assert.deepEqual((await callRpc(ctx, { op: 'credentialList' })).body.value.items, [])

  const missing = await callRpc({ ...ctx, get() {} }, { op: 'credentialList' })
  assert.deepEqual(missing.body.value, { supported: false, items: [] })
  const unavailable = await callRpc({ ...ctx, get() {} }, {
    op: 'credentialSave', realm: 'github.com', username: 'a', secret: 'b',
  })
  assert.equal(unavailable.body.error.code, 'credentials-unavailable')
})
