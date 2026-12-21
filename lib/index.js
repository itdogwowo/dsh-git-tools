/**
 * Host half of dsh-git-tools.
 *
 * One same-origin JSON route exposes read-only Git queries to the Client
 * panel. The browser only names a Session; the Host resolves that Session's
 * directory through DSH's services. No repository path comes from the request
 * body.
 */
import {
  GitQueryError,
  buildSnapshot,
  readCommit,
  readCommitDiff,
  readWorktreeDiff,
  resolveRepository,
} from './git.js'

export const name = 'dsh-git-tools'
export const inject = ['webServer']

export const RPC_PATH = '/api/dsh-git-tools/rpc'

const MAX_BODY_BYTES = 64 * 1024
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/
const OPERATIONS = new Set(['snapshot', 'commit', 'worktreeDiff', 'commitDiff'])

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function failurePayload(code, message) {
  return { ok: false, error: { code, message } }
}

/**
 * Reject cross-site browser requests. Desktop forwards its own requests with
 * no Origin / Sec-Fetch-Site headers (it swaps in its private Host cookie), so
 * missing headers are accepted here; `auth: 'required'` on the route still
 * demands an authenticated Peer.
 * @returns {string} empty when allowed, otherwise a short reason.
 */
export function originFenceFailure(req) {
  const headers = req?.headers ?? {}
  const site = String(headers['sec-fetch-site'] ?? '').trim().toLowerCase()
  if (site === 'cross-site' || site === 'same-site') return 'cross-site request'

  const origin = String(headers.origin ?? '').trim()
  if (origin === '') return ''
  if (origin === 'null') return 'opaque origin'
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    return 'invalid origin'
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'unsupported origin'
  const host = String(headers.host ?? '').trim()
  if (host === '' || parsed.host !== host) return 'origin does not match host'
  return ''
}

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) {
      const error = new Error('request too large')
      error.code = 'too-large'
      throw error
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function serviceOf(ctx, name) {
  if (ctx !== null && ctx !== undefined && typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name)
      if (value !== undefined) return value
    } catch {
      // A missing optional service simply falls through to the next lookup.
    }
  }
  try {
    return ctx?.[name]
  } catch {
    return undefined
  }
}

/**
 * Resolve a Session id to the working directory the Session is using.
 * Live Sessions use workingDirectory; cold Summaries fall back to the Session
 * Controller's list (which is cache-only and does not resume an Agent).
 * @returns {Promise<string|undefined>}
 */
export async function sessionCwd(ctx, sessionId) {
  const sessions = serviceOf(ctx, 'sessions')
  const workingDirectory = serviceOf(ctx, 'workingDirectory')

  if (sessions !== undefined && typeof sessions?.get === 'function'
    && workingDirectory !== undefined && typeof workingDirectory?.get === 'function') {
    try {
      const session = sessions.get(sessionId)
      if (session !== undefined) {
        const cwd = workingDirectory.get(session)
        if (typeof cwd === 'string' && cwd !== '') return cwd
      }
    } catch {
      // Fall through to the cold-summary lookup below.
    }
  }

  const controller = serviceOf(ctx, 'sessionController')
  if (controller !== undefined && typeof controller?.list === 'function') {
    try {
      const value = await controller.list({}, AbortSignal.timeout(4000))
      const row = Array.isArray(value?.items)
        ? value.items.find((item) => item?.sessionId === sessionId)
        : undefined
      if (row !== undefined && typeof row.cwd === 'string' && row.cwd !== '') return row.cwd
    } catch {
      // An unavailable list simply means the Session cannot be resolved.
    }
  }

  return undefined
}

function requireString(value, name) {
  if (typeof value !== 'string' || value === '') {
    throw new GitQueryError('bad-input', `${name} is required.`)
  }
  return value
}

async function runOperation(ctx, body) {
  const operation = body.op
  const sessionId = body.sessionId
  if (typeof operation !== 'string' || !OPERATIONS.has(operation)) {
    throw new GitQueryError('bad-input', 'Unknown operation.')
  }
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    throw new GitQueryError('bad-input', 'A valid sessionId is required.')
  }

  const cwd = await sessionCwd(ctx, sessionId)
  if (cwd === undefined) {
    throw new GitQueryError('session-not-found', 'The current Session could not be resolved.')
  }

  if (operation === 'snapshot') {
    const snapshot = await buildSnapshot(cwd)
    return { sessionId, ...snapshot }
  }

  const repo = await resolveRepository(cwd)
  if (repo.state === 'not-git') {
    throw new GitQueryError('not-git', 'This Session is not in a Git work tree.')
  }
  if (repo.state !== 'ok') {
    throw new GitQueryError(repo.error.code, repo.error.message)
  }

  if (operation === 'commit') {
    return readCommit(repo.root, requireString(body.hash, 'hash'))
  }
  if (operation === 'worktreeDiff') {
    return readWorktreeDiff(repo.root, requireString(body.path, 'path'))
  }
  return readCommitDiff(repo.root, requireString(body.hash, 'hash'), requireString(body.path, 'path'))
}

function errorPayloadOf(error) {
  if (error instanceof GitQueryError) return { code: error.code, message: error.message }
  return { code: 'internal', message: String(error?.message ?? error) }
}

/**
 * Serve the plugin's JSON RPC route.
 * Successful responses are `{ ok: true, value }`; operation failures are
 * `{ ok: false, error: { code, message } }`.
 */
export async function handleRpc(ctx, req, res) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, failurePayload('method-not-allowed', 'Use POST.'))
      return
    }

    const fenced = originFenceFailure(req)
    if (fenced !== '') {
      sendJson(res, 403, failurePayload('forbidden-origin', fenced))
      return
    }

    const contentType = String(req.headers?.['content-type'] ?? '').toLowerCase()
    if (!contentType.startsWith('application/json')) {
      sendJson(res, 415, failurePayload('unsupported-media-type', 'Send application/json.'))
      return
    }

    let body
    try {
      body = JSON.parse(await readBody(req, MAX_BODY_BYTES))
    } catch (error) {
      const tooLarge = error?.code === 'too-large'
      sendJson(res, tooLarge ? 413 : 400, failurePayload(
        tooLarge ? 'request-too-large' : 'bad-json',
        tooLarge ? 'Request is too large.' : 'Request body is not valid JSON.',
      ))
      return
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, failurePayload('bad-json', 'Request body must be an object.'))
      return
    }

    try {
      const value = await runOperation(ctx, body)
      sendJson(res, 200, { ok: true, value })
    } catch (error) {
      const failure = errorPayloadOf(error)
      sendJson(res, 200, failurePayload(failure.code, failure.message))
    }
  } catch (error) {
    if (!res.headersSent) {
      const failure = errorPayloadOf(error)
      sendJson(res, 500, failurePayload(failure.code, failure.message))
    } else {
      try {
        res.end()
      } catch {
        // The connection is already gone.
      }
    }
  }
}

/**
 * Register the route with the Host web server. The route requires DSH's
 * normal authenticated Peer admission; the browser also has to pass the
 * same-origin fence inside handleRpc.
 */
export function apply(ctx) {
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: RPC_PATH,
      auth: 'required',
      handler: (req, res) => handleRpc(ctx, req, res),
    }),
    'dsh-git-tools: read-only git rpc',
  )
}
