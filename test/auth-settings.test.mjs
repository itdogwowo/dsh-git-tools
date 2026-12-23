import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { credentialLookupFor, handleRpc, RPC_PATH } from '../lib/index.js'
import { readHttpsRealmTargets } from '../lib/git.js'
import {
  createAuthSettings,
  DEFAULT_AUTH_SETTINGS,
  normalizeAuthSettings,
  projectKeyForRoot,
} from '../lib/auth-settings.js'

const execFileP = promisify(execFile)

async function git(cwd, args) {
  const { stdout } = await execFileP('git', ['-C', cwd, ...args], { maxBuffer: 8 * 1024 * 1024 })
  return stdout
}

async function makeRepo(t) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-auth-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await git(root, ['init', '-q', '-b', 'main'])
  await git(root, ['remote', 'add', 'origin', 'https://github.com/example/repo.git'])
  await git(root, ['remote', 'add', 'mirror', 'https://gitlab.example.com:8443/team/repo.git'])
  await git(root, ['remote', 'add', 'ssh-only', 'git@gitlab.example.com:team/repo.git'])
  return root
}

function makeService() {
  const records = new Map()
  return {
    records,
    async listRecords() { return [...records].map(([key, record]) => ({ key, kind: record.kind })) },
    async readRecord(key) { return records.get(key) },
    async modifyRecord(key, mutate) {
      const current = records.get(key)
      const next = await mutate(current)
      if (next !== undefined) records.set(key, next)
      return next ?? current
    },
    async deleteRecord(key) { records.delete(key) },
  }
}

function makeCtx({ cwd, sessionId = 'session-test', service = makeService() } = {}) {
  return {
    get(name) {
      if (name === 'sessions') return { get: (id) => (id === sessionId ? { id } : undefined) }
      if (name === 'workingDirectory') return { get: () => cwd }
      if (name === 'credentials') return service
      return undefined
    },
    webServer: { register() { return () => {} } },
    effect(fn) { return fn() },
  }
}

function makeRequest(body) {
  const req = Readable.from([Buffer.from(body, 'utf8')])
  req.method = 'POST'
  req.url = RPC_PATH
  req.headers = { host: '127.0.0.1:3080', 'content-type': 'application/json' }
  return req
}

function makeResponse() {
  return {
    statusCode: 0, headers: {}, headersSent: false, body: '', ended: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; this.headersSent = true },
    end(chunk) { this.ended = true; this.body = chunk === undefined ? '' : String(chunk) },
  }
}

async function callRpc(ctx, payload, options) {
  const res = makeResponse()
  await handleRpc(ctx, makeRequest(JSON.stringify(payload)), res, options)
  return { status: res.statusCode, json: JSON.parse(res.body) }
}

async function makeAuth(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-git-tools-auth-settings-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const settingsPath = join(dir, 'nested', 'auth-settings.json')
  return { settingsPath, auth: createAuthSettings({ settingsPath }) }
}

test('auth settings default to no default and validate ids, projects and realms', () => {
  assert.deepEqual(DEFAULT_AUTH_SETTINGS, { defaultCredentialId: null, projects: {} })
  const fallback = { defaultCredentialId: 'cred-aaaaaaaaaaaaaaaaaaaa', projects: { ['a'.repeat(24)]: { 'github.com': 'cred-bbbbbbbbbbbbbbbbbbbb' } } }
  assert.deepEqual(normalizeAuthSettings(undefined, fallback), fallback)
  const validId = 'cred-bbbbbbbbbbbbbbbbbbbb'
  assert.deepEqual(normalizeAuthSettings({ defaultCredentialId: validId, projects: { ['b'.repeat(24)]: { 'github.com': validId, 'gitlab.example.com:8443': 'none' } } }), {
    defaultCredentialId: validId,
    projects: { ['b'.repeat(24)]: { 'github.com': validId, 'gitlab.example.com:8443': 'none' } },
  })
  const warnings = []
  const normalized = normalizeAuthSettings({
    defaultCredentialId: 'not-an-id',
    projects: {
      bad: { 'github.com': validId },
      ['c'.repeat(24)]: {
        'https://github.com/': validId,
        'github.com:443': validId,
        'github.com': 'elsewhere',
      },
    },
  }, fallback, (message) => warnings.push(message))
  assert.deepEqual(normalized, { defaultCredentialId: fallback.defaultCredentialId, projects: {} })
  assert.ok(warnings.length >= 4)
})

test('createAuthSettings persists default and per-project overrides and forgets deleted credentials', async (t) => {
  const { settingsPath, auth } = await makeAuth(t)
  const one = 'cred-11111111111111111111'
  const two = 'cred-22222222222222222222'
  const project = 'a'.repeat(24)
  assert.deepEqual(await auth.load(), { defaultCredentialId: null, projects: {} })
  await auth.setDefault(one)
  await auth.setProjectOverride(project, 'github.com', two)
  await auth.setProjectOverride(project, 'gitlab.example.com:8443', 'none')
  const stored = JSON.parse(await readFile(settingsPath, 'utf8'))
  assert.deepEqual(stored, {
    defaultCredentialId: one,
    projects: { [project]: { 'github.com': two, 'gitlab.example.com:8443': 'none' } },
  })

  const reloaded = createAuthSettings({ settingsPath })
  assert.deepEqual(await reloaded.load(), {
    defaultCredentialId: one,
    projects: { [project]: { 'github.com': two, 'gitlab.example.com:8443': 'none' } },
  })
  await reloaded.setProjectOverride(project, 'github.com', null)
  assert.deepEqual(reloaded.snapshot().projects, { [project]: { 'gitlab.example.com:8443': 'none' } })
  await reloaded.setDefault(two)
  await reloaded.forgetCredential(two)
  assert.deepEqual(reloaded.snapshot(), { defaultCredentialId: null, projects: { [project]: { 'gitlab.example.com:8443': 'none' } } })
  await assert.rejects(() => reloaded.setDefault('bad'), /Invalid credential id/)
})

test('project keys are stable hashes and do not expose the repository path', () => {
  const key = projectKeyForRoot('C:\\work\\repo')
  assert.match(key, /^[a-f0-9]{24}$/)
  assert.equal(key.includes('work'), false)
  assert.equal(projectKeyForRoot('C:\\work\\repo\\'), key)
  assert.notEqual(projectKeyForRoot('C:\\work\\repo2'), key)
})

test('readHttpsRealmTargets groups fetch and push addresses per realm and skips SSH remotes', async (t) => {
  const root = await makeRepo(t)
  await git(root, ['remote', 'set-url', '--push', 'origin', 'https://push.example.com/example/repo.git'])
  const targets = await readHttpsRealmTargets(root)
  assert.deepEqual(targets, [
    { realm: 'github.com', remotes: [{ name: 'origin', directions: ['fetch'] }] },
    { realm: 'gitlab.example.com:8443', remotes: [{ name: 'mirror', directions: ['fetch', 'push'] }] },
    { realm: 'push.example.com', remotes: [{ name: 'origin', directions: ['push'] }] },
  ])
})

test('default and per-project credential RPCs validate realms and survive reloads', async (t) => {
  const root = await makeRepo(t)
  const service = makeService()
  const ctx = makeCtx({ cwd: root, service })
  const { settingsPath, auth } = await makeAuth(t)
  const options = { authSettings: auth }

  const empty = await callRpc(ctx, { op: 'projectAuthGet', sessionId: 'session-test' }, options)
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.json.value.realms, [
    { realm: 'github.com', remotes: [{ name: 'origin', directions: ['fetch', 'push'] }] },
    { realm: 'gitlab.example.com:8443', remotes: [{ name: 'mirror', directions: ['fetch', 'push'] }] },
  ])
  assert.deepEqual(empty.json.value.overrides, {})
  assert.equal(empty.json.value.defaultCredentialId, null)

  const personal = await callRpc(ctx, { op: 'credentialSave', label: 'Personal', realm: 'github.com', username: 'alice', secret: 'token-a' }, options)
  assert.equal(personal.json.value.label, 'Personal')
  const work = await callRpc(ctx, { op: 'credentialSave', label: 'Work', realm: 'github.com', username: 'alice-work', secret: 'token-b' }, options)
  const gitlab = await callRpc(ctx, { op: 'credentialSave', label: 'GitLab', realm: 'gitlab.example.com:8443', username: 'alice', secret: 'token-c' }, options)
  assert.equal(personal.json.ok, true)
  assert.equal(work.json.ok, true)
  assert.equal(gitlab.json.ok, true)

  const list = await callRpc(ctx, { op: 'credentialList' }, options)
  assert.deepEqual(list.json.value.defaultCredentialId, personal.json.value.id)
  assert.equal(list.json.value.items.length, 3)
  assert.equal(JSON.stringify(list.json).includes('token-'), false)

  const renamed = await callRpc(ctx, { op: 'credentialSave', id: work.json.value.id, label: 'Work GitHub', realm: 'github.com', username: 'alice-work', secret: '' }, options)
  assert.equal(renamed.json.value.id, work.json.value.id)
  assert.equal(renamed.json.value.label, 'Work GitHub')

  const madeDefault = await callRpc(ctx, { op: 'credentialSetDefault', id: work.json.value.id }, options)
  assert.deepEqual(madeDefault.json, { ok: true, value: { defaultCredentialId: work.json.value.id } })
  const missingDefault = await callRpc(ctx, { op: 'credentialSetDefault', id: 'cred-00000000000000000000' }, options)
  assert.equal(missingDefault.json.error.code, 'credential-not-found')

  const setPersonal = await callRpc(ctx, { op: 'projectAuthSet', sessionId: 'session-test', realm: 'github.com', value: personal.json.value.id }, options)
  assert.deepEqual(setPersonal.json.value.overrides, { 'github.com': personal.json.value.id })
  const setNone = await callRpc(ctx, { op: 'projectAuthSet', sessionId: 'session-test', realm: 'gitlab.example.com:8443', value: 'none' }, options)
  assert.deepEqual(setNone.json.value.overrides, { 'github.com': personal.json.value.id, 'gitlab.example.com:8443': 'none' })

  const wrongRealm = await callRpc(ctx, { op: 'projectAuthSet', sessionId: 'session-test', realm: 'github.com', value: gitlab.json.value.id }, options)
  assert.equal(wrongRealm.json.error.code, 'realm-mismatch')
  const badRealm = await callRpc(ctx, { op: 'projectAuthSet', sessionId: 'session-test', realm: 'http://github.com', value: 'none' }, options)
  assert.equal(badRealm.json.error.code, 'invalid-realm')

  const reloaded = createAuthSettings({ settingsPath })
  const afterReload = await callRpc(ctx, { op: 'projectAuthGet', sessionId: 'session-test' }, { authSettings: reloaded })
  assert.deepEqual(afterReload.json.value.overrides, { 'github.com': personal.json.value.id, 'gitlab.example.com:8443': 'none' })
  assert.equal(afterReload.json.value.defaultCredentialId, work.json.value.id)

  // The Host resolver used by fetch/pull/push follows the saved selection.
  const lookup = credentialLookupFor(ctx, root, { authSettings: reloaded })
  assert.deepEqual(await lookup('github.com'), { username: 'alice', secret: 'token-a' })
  assert.equal(await lookup('gitlab.example.com:8443'), undefined)
  // A stale/mismatched stored override is ignored; the matching default is used.
  await reloaded.setProjectOverride(projectKeyForRoot(root), 'github.com', gitlab.json.value.id)
  assert.deepEqual(await lookup('github.com'), { username: 'alice-work', secret: 'token-b' })

  const cleared = await callRpc(ctx, { op: 'projectAuthSet', sessionId: 'session-test', realm: 'github.com', value: null }, { authSettings: reloaded })
  assert.deepEqual(cleared.json.value.overrides, { 'gitlab.example.com:8443': 'none' })
  assert.deepEqual(await lookup('github.com'), { username: 'alice-work', secret: 'token-b' })

  const deleted = await callRpc(ctx, { op: 'credentialDelete', id: work.json.value.id }, { authSettings: reloaded })
  assert.equal(deleted.json.ok, true)
  const afterDelete = await callRpc(ctx, { op: 'credentialList' }, { authSettings: reloaded })
  assert.equal(afterDelete.json.value.defaultCredentialId, null)
  assert.equal(afterDelete.json.value.items.some((item) => item.id === work.json.value.id), false)
  // Deleting the default leaves a single github.com credential, so automatic
  // realm matching safely picks it; gitlab.example.com still opts out.
  assert.deepEqual(await lookup('github.com'), { username: 'alice', secret: 'token-a' })
  assert.equal(await lookup('gitlab.example.com:8443'), undefined)
  await reloaded.setProjectOverride(projectKeyForRoot(root), 'gitlab.example.com:8443', null)
  assert.deepEqual(await lookup('gitlab.example.com:8443'), { username: 'alice', secret: 'token-c' })
})
