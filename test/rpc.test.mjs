import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile, mkdir, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  apply,
  handleRpc,
  originFenceFailure,
  RPC_PATH,
  sessionCwd,
} from '../lib/index.js'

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

async function makeRepo(t) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-rpc-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await git(root, ['init', '-q', '-b', 'main'])
  await git(root, ['config', 'user.name', 'Test Author'])
  await git(root, ['config', 'user.email', 'test@example.com'])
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
    webServer: {
      register() {
        return () => {}
      },
    },
    effect(fn) {
      return fn()
    },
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

async function callRpc(ctx, payload, headers = {}) {
  const res = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: {
      host: '127.0.0.1:3080',
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(payload),
  }), res)
  return { res, json: JSON.parse(res.body) }
}

test('apply registers one exact, authenticated route and returns its disposer', () => {
  let disposer
  let routes = 0
  const ctx = {
    webServer: {
      register(route) {
        routes += 1
        assert.equal(route.kind, 'exact')
        assert.equal(route.path, RPC_PATH)
        assert.equal(route.auth, 'required')
        assert.equal(typeof route.handler, 'function')
        disposer = () => {}
        return disposer
      },
    },
    effect(fn) {
      return fn()
    },
  }
  apply(ctx)
  assert.equal(routes, 1)
  assert.equal(typeof disposer, 'function')
})

test('originFenceFailure allows same-origin and header-less desktop requests, rejects others', () => {
  assert.equal(originFenceFailure({ headers: {} }), '')
  assert.equal(originFenceFailure({
    headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' },
  }), '')
  assert.match(originFenceFailure({
    headers: { host: '127.0.0.1:3080', origin: 'https://evil.example' },
  }), /origin/)
  assert.match(originFenceFailure({ headers: { 'sec-fetch-site': 'cross-site' } }), /cross-site/)
  assert.match(originFenceFailure({ headers: { 'sec-fetch-site': 'same-site' } }), /cross-site/)
  assert.match(originFenceFailure({ headers: { origin: 'null' } }), /opaque/)
  assert.match(originFenceFailure({ headers: { host: '127.0.0.1:3080', origin: 'not a url' } }), /invalid/)
})

test('handleRpc enforces method, media type, origin, and JSON shape', async () => {
  const ctx = makeCtx({ cwd: '/unused' })

  const getRes = makeResponse()
  await handleRpc(ctx, makeRequest({ method: 'GET' }), getRes)
  assert.equal(getRes.statusCode, 405)

  const wrongType = makeResponse()
  await handleRpc(ctx, makeRequest({ headers: { host: '127.0.0.1:3080' }, body: '{}' }), wrongType)
  assert.equal(wrongType.statusCode, 415)

  const badJson = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
    body: 'not json',
  }), badJson)
  assert.equal(badJson.statusCode, 400)

  const crossSite = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: { host: '127.0.0.1:3080', 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ op: 'snapshot', sessionId: 'session-test' }),
  }), crossSite)
  assert.equal(crossSite.statusCode, 403)

  const mismatch = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: { host: '127.0.0.1:3080', origin: 'https://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'snapshot', sessionId: 'session-test' }),
  }), mismatch)
  assert.equal(mismatch.statusCode, 403)

  const nullBody = makeResponse()
  await handleRpc(ctx, makeRequest({
    headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
    body: 'null',
  }), nullBody)
  assert.equal(nullBody.statusCode, 400)
})

test('snapshot RPC resolves the Session cwd on the Host and ignores a body cwd', async (t) => {
  const root = await makeRepo(t)
  const cwd = await realpath(root)
  const ctx = makeCtx({ cwd })
  const { res, json } = await callRpc(ctx, {
    op: 'snapshot',
    sessionId: 'session-test',
    cwd: '/definitely/not/the/session/directory',
    root: '/definitely/not/the/session/directory',
  }, { origin: 'http://127.0.0.1:3080' })
  assert.equal(res.statusCode, 200)
  assert.equal(json.ok, true)
  assert.equal(json.value.sessionId, 'session-test')
  assert.equal(json.value.state, 'ok')
  assert.equal(json.value.repo.root, cwd)
  assert.equal(json.value.changes.counts.modified, 1)
  assert.ok(json.value.commits.length >= 1)
})

test('commit, commitDiff, and worktreeDiff RPCs round-trip the snapshot data', async (t) => {
  const root = await makeRepo(t)
  const ctx = makeCtx({ cwd: root })
  const snapshot = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-test' })
  const hash = snapshot.json.value.commits[0].hash

  const commit = await callRpc(ctx, { op: 'commitDetail', sessionId: 'session-test', hash })
  assert.equal(commit.json.ok, true)
  assert.equal(commit.json.value.hash, hash)
  assert.equal(commit.json.value.files[0].path, 'a.txt')

  const commitDiff = await callRpc(ctx, { op: 'commitDiff', sessionId: 'session-test', hash, path: 'a.txt' })
  assert.equal(commitDiff.json.ok, true)
  assert.match(commitDiff.json.value.text, /\+a/)

  const worktree = await callRpc(ctx, { op: 'worktreeDiff', sessionId: 'session-test', path: 'a.txt' })
  assert.equal(worktree.json.ok, true)
  assert.equal(worktree.json.value.stages[0].stage, 'unstaged')
})

test('unknown Sessions and invalid operations return structured failures', async (t) => {
  const root = await makeRepo(t)
  const ctx = makeCtx({ cwd: root })

  const unknownSession = await callRpc(ctx, { op: 'snapshot', sessionId: 'session-missing' })
  assert.equal(unknownSession.json.ok, false)
  assert.equal(unknownSession.json.error.code, 'session-not-found')

  const badOp = await callRpc(ctx, { op: 'drop-database', sessionId: 'session-test' })
  assert.equal(badOp.json.ok, false)
  assert.equal(badOp.json.error.code, 'bad-input')

  const badSessionShape = await callRpc(ctx, { op: 'snapshot', sessionId: 'bad session id' })
  assert.equal(badSessionShape.json.ok, false)
  assert.equal(badSessionShape.json.error.code, 'bad-input')

  const badHash = await callRpc(ctx, { op: 'commitDetail', sessionId: 'session-test', hash: 'zzzz' })
  assert.equal(badHash.json.ok, false)
  assert.equal(badHash.json.error.code, 'bad-input')
})

test('sessionCwd falls back to the Session Controller list for a cold Session', async (t) => {
  const root = await makeRepo(t)
  const ctx = {
    get(name) {
      if (name === 'sessionController') {
        return {
          async list() {
            return { items: [{ sessionId: 'cold-session', cwd: root }] }
          },
        }
      }
      return undefined
    },
  }
  assert.equal(await sessionCwd(ctx, 'cold-session'), root)
  assert.equal(await sessionCwd(ctx, 'other-session'), undefined)

  const { json } = await callRpc(ctx, { op: 'snapshot', sessionId: 'cold-session' })
  assert.equal(json.ok, true)
  assert.equal(json.value.state, 'ok')
})

test('sessionCwd uses the live Session before its stored summary', async (t) => {
  const root = await makeRepo(t)
  let readLive = false
  const ctx = {
    get(name) {
      if (name === 'sessions') {
        return { get: (id) => (id === 'live' ? { id } : undefined) }
      }
      if (name === 'workingDirectory') {
        return {
          get() {
            readLive = true
            return root
          },
        }
      }
      return undefined
    },
  }
  assert.equal(await sessionCwd(ctx, 'live'), root)
  assert.equal(readLive, true)
})

test('snapshot RPC reports a plain directory as not-git rather than failing', async (t) => {
  const plain = await mkdtemp(join(tmpdir(), 'dsh-git-tools-plain-'))
  t.after(() => rm(plain, { recursive: true, force: true }))
  await mkdir(join(plain, 'sub'), { recursive: true })
  const { json } = await callRpc(makeCtx({ cwd: plain }), { op: 'snapshot', sessionId: 'session-test' })
  assert.equal(json.ok, true)
  assert.equal(json.value.state, 'not-git')
})
