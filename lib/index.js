/**
 * Host half of dsh-git-tools.
 *
 * One same-origin JSON route exposes the session-scoped Git workbench to the
 * Client panel: read-only history/diff queries plus explicit local mutations
 * and network sync, plus the global settings page's HTTPS realm credential
 * operations. The browser only names a Session for repository operations; the
 * Host resolves that Session's directory through DSH's services. No repository
 * path comes from the request body, and push requires `confirm: true` bound to
 * the branch, upstream, and HEAD shown in the confirmation.
 */
import {
  GitQueryError,
  buildSnapshot,
  commitChanges,
  createBranch,
  fetchAll,
  pullBranch,
  pushBranch,
  readCommit,
  readCommitDiff,
  readWorktreeDiff,
  redactRemoteUrls,
  resolveRepository,
  stageAll,
  stagePaths,
  switchBranch,
  unstageAll,
  unstagePaths,
} from './git.js'
import {
  credentialForRealm,
  deleteRealmCredential,
  listRealmCredentials,
  saveRealmCredential,
} from './credentials.js'
import { suggestCommitMessage } from './commit-assistant.js'
import { createUiSettings } from './ui-settings.js'

export const name = 'dsh-git-tools'
export const inject = ['webServer']

export const RPC_PATH = '/api/dsh-git-tools/rpc'

const MAX_BODY_BYTES = 64 * 1024
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/
const MAX_ACTION_PATHS = 200
const OPERATIONS = new Set([
  'snapshot', 'commitDetail', 'worktreeDiff', 'commitDiff',
  'stage', 'unstage', 'stageAll', 'unstageAll', 'commit',
  'checkout', 'createBranch', 'fetch', 'pull', 'push',
  'credentialList', 'credentialSave', 'credentialDelete',
  'uiSettingsGet', 'uiSettingsUpdate',
  'suggestCommitMessage',
])
const CREDENTIAL_OPERATIONS = new Set(['credentialList', 'credentialSave', 'credentialDelete'])
const UI_SETTINGS_OPERATIONS = new Set(['uiSettingsGet', 'uiSettingsUpdate'])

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

function requirePaths(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ACTION_PATHS) {
    throw new GitQueryError('bad-input', `paths must be an array of 1-${MAX_ACTION_PATHS} file paths.`)
  }
  for (const path of value) {
    if (typeof path !== 'string' || path === '') {
      throw new GitQueryError('bad-input', 'Every path must be a non-empty string.')
    }
  }
  return value
}

function optionalBoolean(value, name) {
  if (value === undefined) return false
  if (typeof value !== 'boolean') {
    throw new GitQueryError('bad-input', `${name} must be a boolean.`)
  }
  return value
}

function optionalStringOrNull(value, name) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value === '') {
    throw new GitQueryError('bad-input', `${name} must be a non-empty string or null.`)
  }
  return value
}

async function runOperation(ctx, body, options = {}) {
  const operation = body.op
  const sessionId = body.sessionId
  if (typeof operation !== 'string' || !OPERATIONS.has(operation)) {
    throw new GitQueryError('bad-input', 'Unknown operation.')
  }
  if (UI_SETTINGS_OPERATIONS.has(operation)) {
    return runUiSettingsOperation(operation, body, options)
  }
  if (CREDENTIAL_OPERATIONS.has(operation)) {
    return runCredentialOperation(ctx, operation, body)
  }
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    throw new GitQueryError('bad-input', 'A valid sessionId is required.')
  }

  // Validate the body shape before resolving the Session or repository.
  let payload = {}
  switch (operation) {
    case 'stage':
    case 'unstage':
      payload = { paths: requirePaths(body.paths) }
      break
    case 'commit':
      payload = { message: requireString(body.message, 'message'), amend: optionalBoolean(body.amend, 'amend') }
      break
    case 'checkout':
      payload = {
        branch: requireString(body.branch, 'branch'),
        confirmDirty: optionalBoolean(body.confirmDirty, 'confirmDirty'),
      }
      break
    case 'createBranch':
      payload = {
        branch: requireString(body.branch, 'branch'),
        startPoint: optionalStringOrNull(body.startPoint, 'startPoint'),
      }
      break
    case 'fetch':
      payload = { remote: optionalStringOrNull(body.remote, 'remote') }
      break
    case 'push':
      if (body.confirm !== true) {
        throw new GitQueryError('confirmation-required', 'Pushing requires explicit confirmation.')
      }
      payload = {
        branch: requireString(body.branch, 'branch'),
        upstream: requireString(body.upstream, 'upstream'),
        head: requireString(body.head, 'head'),
      }
      break
    case 'commitDetail':
    case 'commitDiff':
      payload = { hash: requireString(body.hash, 'hash') }
      if (operation === 'commitDiff') payload.path = requireString(body.path, 'path')
      break
    case 'worktreeDiff':
      payload = { path: requireString(body.path, 'path') }
      break
    case 'snapshot':
    case 'stageAll':
    case 'unstageAll':
    case 'pull':
    case 'suggestCommitMessage':
      break
    default:
      throw new GitQueryError('bad-input', 'Unknown operation.')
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

  const credentialLookup = credentialLookupFor(ctx)
  switch (operation) {
    case 'stage':
      return stagePaths(repo.root, payload.paths)
    case 'unstage':
      return unstagePaths(repo.root, payload.paths)
    case 'stageAll':
      return stageAll(repo.root)
    case 'unstageAll':
      return unstageAll(repo.root)
    case 'commit':
      return commitChanges(repo.root, payload)
    case 'checkout':
      return switchBranch(repo.root, payload.branch, { confirmDirty: payload.confirmDirty })
    case 'createBranch':
      return createBranch(repo.root, payload.branch, payload.startPoint)
    case 'fetch':
      return fetchAll(repo.root, payload.remote, credentialLookup)
    case 'pull':
      return pullBranch(repo.root, credentialLookup)
    case 'push':
      return pushBranch(repo.root, payload, credentialLookup)
    case 'suggestCommitMessage':
      return suggestCommitMessage(ctx, repo.root, sessionId)
    case 'commitDetail':
      return readCommit(repo.root, payload.hash)
    case 'worktreeDiff':
      return readWorktreeDiff(repo.root, payload.path)
    case 'commitDiff':
      return readCommitDiff(repo.root, payload.hash, payload.path)
    default:
      throw new GitQueryError('bad-input', 'Unknown operation.')
  }
}

/**
 * Global main-panel preference operations. They need no Session and never read
 * a repository; the sidebar placement survives plugin reloads in the DSH cache
 * directory rather than in DSH's memory-only pin state.
 */
async function runUiSettingsOperation(operation, body, options) {
  const settings = options?.uiSettings
  if (settings === undefined) {
    throw new GitQueryError('ui-settings-failed', 'UI settings are not available.')
  }
  await settings.load()
  if (operation === 'uiSettingsGet') return settings.snapshot()
  try {
    return await settings.update({ sidebarPlacement: body.sidebarPlacement })
  } catch {
    throw new GitQueryError('ui-settings-failed', 'Could not save UI settings.')
  }
}

function credentialLookupFor(ctx) {
  const service = serviceOf(ctx, 'credentials')
  if (service === undefined) return undefined
  return (realm) => credentialForRealm(service, realm)
}

/**
 * Global main-panel operations that manage DSH credential records owned by
 * this plugin. They intentionally need no Session: the settings screen works
 * without a workspace open. Secrets are write-only from the browser's view.
 */
async function runCredentialOperation(ctx, operation, body) {
  const service = serviceOf(ctx, 'credentials')
  switch (operation) {
    case 'credentialList':
      return listRealmCredentials(service)
    case 'credentialSave':
      return saveRealmCredential(service, {
        realm: body.realm,
        username: body.username,
        secret: body.secret,
      })
    case 'credentialDelete':
      return deleteRealmCredential(service, body.id)
    default:
      throw new GitQueryError('bad-input', 'Unknown credential operation.')
  }
}

function errorPayloadOf(error) {
  if (error instanceof GitQueryError) {
    return { code: error.code, message: redactRemoteUrls(error.message) }
  }
  return { code: 'internal', message: redactRemoteUrls(String(error?.message ?? error)) }
}

/**
 * Serve the plugin's JSON RPC route.
 * Successful responses are `{ ok: true, value }`; operation failures are
 * `{ ok: false, error: { code, message } }`.
 */
export async function handleRpc(ctx, req, res, options = {}) {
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
      const value = await runOperation(ctx, body, options)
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
  const uiSettings = createUiSettings()
  void uiSettings.load()
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: RPC_PATH,
      auth: 'required',
      handler: (req, res) => handleRpc(ctx, req, res, { uiSettings }),
    }),
    'dsh-git-tools: git workbench rpc',
  )
}
