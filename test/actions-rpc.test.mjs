import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { RPC_PATH, handleRpc } from '../lib/index.js'

process.env.GIT_CONFIG_GLOBAL = '/dev/null'
process.env.GIT_CONFIG_SYSTEM = '/dev/null'

const execFileP = promisify(execFile)

async function git(cwd, args) {
  const { stdout } = await execFileP('git', ['-C', cwd, ...args], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
    maxBuffer: 8 * 1024 * 1024,
  })
  return stdout
}

async function initRepo(dir) {
  await mkdir(dir, { recursive: true })
  await git(dir, ['init', '-q', '-b', 'main'])
  await git(dir, ['config', 'user.name', 'Test Author'])
  await git(dir, ['config', 'user.email', 'test@example.com'])
}

async function makeRepo(t) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-rpc-actions-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  await initRepo(root)
  await writeFile(join(root, 'a.txt'), 'a\n')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', 'Initial fixture'])
  await writeFile(join(root, 'a.txt'), 'a\nb\n')
  return root
}

function makeRequest({ method = 'POST', headers = {}, body } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body, 'utf8')])
  req.method = method
  req.url = RPC_PATH
  req.headers = headers
  return req
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    headersSent: false,
    body: '',
    ended: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
      this.headersSent = true
    },
    end(chunk) {
      this.ended = true
      this.body = chunk === undefined ? '' : String(chunk)
    },
  }
}

function makeCtx({ sessionId = 'session-test', cwd } = {}) {
  return {
    get(name) {
      if (name === 'sessions') {
        return { get: (id) => (id === sessionId ? { id } : undefined) }
      }
      if (name === 'workingDirectory') {
        return { get: () => cwd }
      }
      return undefined
    },
  }
}

async function callRpc(ctx, payload) {
  const res = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: {
      host: '127.0.0.1:3080',
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  }), res)
  return { res, json: JSON.parse(res.body) }
}

async function makeRemote(t) {
  const parent = await mkdtemp(join(tmpdir(), 'dsh-git-tools-rpc-sync-'))
  t.after(() => rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const bare = join(parent, 'origin.git')
  const local = join(parent, 'local')
  const other = join(parent, 'other')
  await git(parent, ['init', '--bare', '-q', '-b', 'main', bare])
  await initRepo(local)
  await writeFile(join(local, 'file.txt'), 'base\n')
  await git(local, ['add', '-A'])
  await git(local, ['commit', '-q', '-m', 'Base'])
  await git(local, ['remote', 'add', 'origin', bare])
  await git(local, ['push', '-q', '-u', 'origin', 'main'])
  await git(parent, ['clone', '-q', bare, other])
  await git(other, ['config', 'user.name', 'Test Author'])
  await git(other, ['config', 'user.email', 'test@example.com'])
  return { parent, bare, local, other }
}

test('stage, unstage, stageAll, unstageAll, commit, and commitDetail round-trip through the RPC', async (t) => {
  const root = await makeRepo(t)
  const ctx = makeCtx({ cwd: root })
  const snapshot = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(snapshot.json.value.changes.files[0].unstaged, true)

  const outside = join(root, '..')
  const staged = await callRpc(ctx, {
    op: 'stage', sessionId: 'session-test', paths: ['a.txt'], cwd: outside, root: '/not/allowed',
  })
  assert.equal(staged.json.ok, true)
  assert.deepEqual(staged.json.value, { paths: ['a.txt'] })
  let current = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(current.json.value.changes.files[0].staged, true)
  assert.equal(current.json.value.changes.files[0].unstaged, false)

  const unstage = await callRpc(ctx, { op: 'unstage', sessionId: 'session-test', paths: ['a.txt'] })
  assert.equal(unstage.json.ok, true)
  current = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(current.json.value.changes.files[0].unstaged, true)

  const all = await callRpc(ctx, { op: 'stageAll', sessionId: 'session-test' })
  assert.deepEqual(all.json.value, { all: true })
  const none = await callRpc(ctx, { op: 'unstageAll', sessionId: 'session-test' })
  assert.deepEqual(none.json.value, { all: true })
  await callRpc(ctx, { op: 'stageAll', sessionId: 'session-test' })

  const commit = await callRpc(ctx, {
    op: 'commit',
    sessionId: 'session-test',
    message: 'RPC commit\n\nBody from the RPC test.',
    amend: false,
  })
  assert.equal(commit.json.ok, true)
  assert.match(commit.json.value.hash, /^[0-9a-f]{40,64}$/)
  assert.equal(commit.json.value.subject, 'RPC commit')
  assert.equal(commit.json.value.amended, false)

  current = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(current.json.value.commitTotal, 2)
  assert.equal(current.json.value.head.oid, commit.json.value.hash)
  assert.equal(current.json.value.changes.total, 0)

  const detail = await callRpc(ctx, {
    op: 'commitDetail', sessionId: 'session-test', hash: commit.json.value.hash,
  })
  assert.equal(detail.json.ok, true)
  assert.equal(detail.json.value.subject, 'RPC commit')
  assert.equal(detail.json.value.body.trim(), 'Body from the RPC test.')
  assert.equal(detail.json.value.files[0].path, 'a.txt')

  const legacyReadShape = await callRpc(ctx, {
    op: 'commit', sessionId: 'session-test', hash: commit.json.value.hash,
  })
  assert.equal(legacyReadShape.json.ok, false)
  assert.equal(legacyReadShape.json.error.code, 'bad-input')
})

test('branch RPCs create, switch, validate, and ignore body cwd fields', async (t) => {
  const root = await makeRepo(t)
  await callRpc(makeCtx({ cwd: root }), { op: 'stageAll', sessionId: 'session-test' })
  await callRpc(makeCtx({ cwd: root }), { op: 'commit', sessionId: 'session-test', message: 'Base work' })
  const base = (await git(root, ['rev-parse', 'HEAD'])).trim()
  const ctx = makeCtx({ cwd: root })

  const created = await callRpc(ctx, {
    op: 'createBranch', sessionId: 'session-test', branch: 'feature/demo', cwd: '/elsewhere', root: '/elsewhere',
  })
  assert.equal(created.json.ok, true)
  assert.deepEqual(created.json.value, { branch: 'feature/demo', startPoint: null })
  let snapshot = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(snapshot.json.value.head.branch, 'feature/demo')

  const checkout = await callRpc(ctx, {
    op: 'checkout', sessionId: 'session-test', branch: 'main', cwd: '/elsewhere',
  })
  assert.equal(checkout.json.ok, true)
  assert.deepEqual(checkout.json.value, { branch: 'main', unchanged: false })
  snapshot = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(snapshot.json.value.head.branch, 'main')

  await writeFile(join(root, 'a.txt'), 'a\nuncommitted\n')
  const needsConfirm = await callRpc(ctx, {
    op: 'checkout', sessionId: 'session-test', branch: 'feature/demo',
  })
  assert.equal(needsConfirm.json.ok, false)
  assert.equal(needsConfirm.json.error.code, 'checkout-needs-confirm')
  assert.equal((await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })).json.value.head.branch, 'main')
  await git(root, ['restore', 'a.txt'])

  const fromBase = await callRpc(ctx, {
    op: 'createBranch', sessionId: 'session-test', branch: 'from-base', startPoint: base,
  })
  assert.equal(fromBase.json.ok, true)
  assert.equal(fromBase.json.value.startPoint, base)
  assert.equal((await git(root, ['rev-parse', 'HEAD'])).trim(), base)
  assert.equal((await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })).json.value.head.branch, 'from-base')

  const exists = await callRpc(ctx, { op: 'createBranch', sessionId: 'session-test', branch: 'from-base' })
  assert.equal(exists.json.ok, false)
  assert.equal(exists.json.error.code, 'branch-exists')

  const invalid = await callRpc(ctx, { op: 'createBranch', sessionId: 'session-test', branch: 'bad..name' })
  assert.equal(invalid.json.error.code, 'invalid-branch')
  const missing = await callRpc(ctx, { op: 'checkout', sessionId: 'session-test', branch: 'does-not-exist' })
  assert.equal(missing.json.error.code, 'branch-not-found')
})

test('fetch, pull, and confirmation-gated push RPCs work against a local remote', async (t) => {
  const { bare, local, other } = await makeRemote(t)
  const localCtx = makeCtx({ cwd: local })
  const otherCtx = makeCtx({ cwd: other })
  const initialRemote = (await git(bare, ['rev-parse', 'refs/heads/main'])).trim()

  await writeFile(join(local, 'file.txt'), 'from rpc local\n')
  const staged = await callRpc(localCtx, {
    op: 'stageAll', sessionId: 'session-test', cwd: other, root: other,
  })
  assert.equal(staged.json.ok, true)
  const commit = await callRpc(localCtx, {
    op: 'commit', sessionId: 'session-test', message: 'RPC local change', cwd: other,
  })
  assert.equal(commit.json.ok, true)
  const localHead = commit.json.value.hash

  for (const confirm of [undefined, false, 'yes', 1]) {
    const payload = { op: 'push', sessionId: 'session-test', cwd: other }
    if (confirm !== undefined) payload.confirm = confirm
    const rejected = await callRpc(localCtx, payload)
    assert.equal(rejected.json.ok, false)
    assert.equal(rejected.json.error.code, 'confirmation-required')
  }
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), initialRemote)

  const stalePlan = await callRpc(localCtx, {
    op: 'push',
    sessionId: 'session-test',
    confirm: true,
    branch: 'main',
    upstream: 'origin/main',
    head: '0'.repeat(40),
  })
  assert.equal(stalePlan.json.ok, false)
  assert.equal(stalePlan.json.error.code, 'plan-changed')
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), initialRemote)

  const pushed = await callRpc(localCtx, {
    op: 'push',
    sessionId: 'session-test',
    confirm: true,
    branch: 'main',
    upstream: 'origin/main',
    head: localHead,
    cwd: other,
    root: other,
  })
  assert.equal(pushed.json.ok, true)
  assert.deepEqual(pushed.json.value, { branch: 'main', remote: 'origin', upstream: 'origin/main' })
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), localHead)

  const fetched = await callRpc(otherCtx, { op: 'fetch', sessionId: 'session-test' })
  assert.equal(fetched.json.ok, true)
  assert.deepEqual(fetched.json.value, { remote: 'all' })
  let snapshot = await callRpc(otherCtx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(snapshot.json.value.upstream.behind, 1)

  const pulled = await callRpc(otherCtx, { op: 'pull', sessionId: 'session-test', cwd: local, root: local })
  assert.equal(pulled.json.ok, true)
  assert.deepEqual(pulled.json.value, { branch: 'main', remote: 'origin', upstream: 'origin/main' })
  assert.equal(await readFile(join(other, 'file.txt'), 'utf8'), 'from rpc local\n')
  snapshot = await callRpc(otherCtx, { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(snapshot.json.value.head.oid, localHead)
  assert.equal(snapshot.json.value.upstream.behind, 0)

  const single = await callRpc(otherCtx, { op: 'fetch', sessionId: 'session-test', remote: 'origin' })
  assert.deepEqual(single.json.value, { remote: 'origin' })
  const noRemote = await callRpc(otherCtx, { op: 'fetch', sessionId: 'session-test', remote: 'unknown' })
  assert.equal(noRemote.json.error.code, 'no-remote')
})

test('mutation RPCs validate shapes and paths without trusting body overrides', async (t) => {
  const root = await makeRepo(t)
  const ctx = makeCtx({ cwd: root })
  const outside = join(root, '..')

  const cases = [
    [{ op: 'stage', sessionId: 'session-test' }, 'bad-input'],
    [{ op: 'stage', sessionId: 'session-test', paths: [] }, 'bad-input'],
    [{ op: 'stage', sessionId: 'session-test', paths: 'a.txt' }, 'bad-input'],
    [{ op: 'stage', sessionId: 'session-test', paths: [42] }, 'bad-input'],
    [{ op: 'stage', sessionId: 'session-test', paths: ['a.txt', ''] }, 'bad-input'],
    [{ op: 'stage', sessionId: 'session-test', paths: ['../outside'] }, 'bad-path'],
    [{ op: 'stage', sessionId: 'session-test', paths: ['not-there.txt'] }, 'file-not-changed'],
    [{ op: 'unstage', sessionId: 'session-test', paths: ['a.txt'] }, 'not-staged'],
    [{ op: 'commit', sessionId: 'session-test' }, 'bad-input'],
    [{ op: 'commit', sessionId: 'session-test', message: '' }, 'bad-input'],
    [{ op: 'commit', sessionId: 'session-test', message: 'x', amend: 'yes' }, 'bad-input'],
    [{ op: 'commit', sessionId: 'session-test', message: 'x' }, 'nothing-to-commit'],
    [{ op: 'checkout', sessionId: 'session-test' }, 'bad-input'],
    [{ op: 'checkout', sessionId: 'session-test', branch: 42 }, 'bad-input'],
    [{ op: 'checkout', sessionId: 'session-test', branch: 'missing' }, 'branch-not-found'],
    [{ op: 'checkout', sessionId: 'session-test', branch: 'main', confirmDirty: 'yes' }, 'bad-input'],
    [{ op: 'createBranch', sessionId: 'session-test' }, 'bad-input'],
    [{ op: 'createBranch', sessionId: 'session-test', branch: 'ok', startPoint: 123 }, 'bad-input'],
    [{ op: 'createBranch', sessionId: 'session-test', branch: 'bad..name' }, 'invalid-branch'],
    [{ op: 'fetch', sessionId: 'session-test', remote: 42 }, 'bad-input'],
    [{ op: 'push', sessionId: 'session-test' }, 'confirmation-required'],
    [{ op: 'push', sessionId: 'session-test', confirm: false }, 'confirmation-required'],
    [{ op: 'push', sessionId: 'session-test', confirm: 'true' }, 'confirmation-required'],
    [{ op: 'push', sessionId: 'session-test', confirm: true }, 'bad-input'],
    [{ op: 'push', sessionId: 'session-test', confirm: true, branch: 'main', upstream: 'origin/main' }, 'bad-input'],
    [{ op: 'stageAll', sessionId: 'session-test', cwd: outside, root: outside }, null],
    [{ op: 'unstageAll', sessionId: 'session-test', cwd: outside, root: outside }, null],
  ]

  for (const [payload, expectedCode] of cases) {
    const { json } = await callRpc(ctx, payload)
    if (expectedCode === null) {
      assert.equal(json.ok, true, JSON.stringify(payload))
    } else {
      assert.equal(json.ok, false, JSON.stringify(payload))
      assert.equal(json.error.code, expectedCode, JSON.stringify(payload) + ' -> ' + JSON.stringify(json))
    }
  }

  const missingSession = await callRpc(ctx, {
    op: 'stageAll', sessionId: 'session-does-not-exist',
  })
  assert.equal(missingSession.json.error.code, 'session-not-found')
  const unknown = await callRpc(ctx, { op: 'drop-database', sessionId: 'session-test' })
  assert.equal(unknown.json.error.code, 'bad-input')
})
