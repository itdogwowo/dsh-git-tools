/**
 * Host-side HTTPS realm credentials for the Git workbench.
 *
 * A realm is a host (plus optional non-default port) such as `github.com`.
 * Values live only as DSH credential records owned by this plugin:
 * `dsh-git-tools/realm-<hash>`, `kind: 'grant'`, payload
 * `{ version: 1, realm, username, secret }`. The Host never sends a secret to
 * the browser and never writes it to Git config or repository files.
 */
import { createHash } from 'node:crypto'
import { GitQueryError } from './git.js'

export const CREDENTIAL_SCOPE = 'dsh-git-tools'

const KEY_ID_RE = /^realm-[a-f0-9]{20}$/
const MAX_REALM_LENGTH = 255
const MAX_USERNAME_LENGTH = 256
const MAX_SECRET_LENGTH = 4096
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

/**
 * Canonicalise a realm. Accepts `github.com`, `github.com:8443`, or an
 * `https://` origin with no path, query, fragment, or userinfo.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeRealm(value) {
  if (typeof value !== 'string') {
    throw new GitQueryError('invalid-realm', 'Enter a realm such as github.com.')
  }
  if (CONTROL_RE.test(value)) {
    throw new GitQueryError('invalid-realm', 'Enter a realm such as github.com.')
  }
  const raw = value.trim()
  if (raw === '' || raw.length > MAX_REALM_LENGTH) {
    throw new GitQueryError('invalid-realm', 'Enter a realm such as github.com.')
  }
  let url
  try {
    if (raw.includes('://')) {
      url = new URL(raw)
    } else {
      const hostOnly = raw.replace(/\/+$/, '')
      if (/[/?#@\s]/.test(hostOnly)) throw new TypeError('not a host')
      url = new URL('https://' + hostOnly)
    }
  } catch {
    throw new GitQueryError('invalid-realm', 'Enter a host such as github.com.')
  }
  if (url.protocol !== 'https:') {
    throw new GitQueryError('invalid-realm', 'Only HTTPS realms are supported.')
  }
  if (url.username !== '' || url.password !== '') {
    throw new GitQueryError('invalid-realm', 'Enter the host only; the username belongs in its own field.')
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new GitQueryError('invalid-realm', 'Enter the host only, without a repository path.')
  }
  const host = url.host.toLowerCase()
  if (host === '' || host.length > MAX_REALM_LENGTH || CONTROL_RE.test(host)) {
    throw new GitQueryError('invalid-realm', 'Enter a host such as github.com.')
  }
  return host
}

function normalizeUsername(value) {
  if (typeof value !== 'string') {
    throw new GitQueryError('invalid-username', 'Enter a username.')
  }
  const text = value.trim()
  if (text === '' || text.length > MAX_USERNAME_LENGTH || CONTROL_RE.test(text)) {
    throw new GitQueryError('invalid-username', 'Enter a username without control characters.')
  }
  return text
}

function validateSecret(value, required) {
  if (typeof value !== 'string' || (required && value === '')) {
    throw new GitQueryError('invalid-secret', 'Enter a token or password.')
  }
  if (value.length > MAX_SECRET_LENGTH || CONTROL_RE.test(value)) {
    throw new GitQueryError('invalid-secret', 'The token or password contains unsupported characters or is too long.')
  }
  return value
}

/** Stable, grammar-safe DSH credential record id for one realm. */
export function credentialIdForRealm(realm) {
  const digest = createHash('sha256').update(realm, 'utf8').digest('hex')
  return 'realm-' + digest.slice(0, 20)
}

export function credentialRecordKey(id) {
  if (typeof id !== 'string' || !KEY_ID_RE.test(id)) {
    throw new GitQueryError('bad-input', 'The credential id is not valid.')
  }
  return CREDENTIAL_SCOPE + '/' + id
}

function safeRecord(record) {
  if (record === null || record === undefined || record.kind !== 'grant') return null
  const payload = record.payload
  if (payload === null || typeof payload !== 'object' || payload.version !== 1) return null
  if (typeof payload.realm !== 'string' || typeof payload.username !== 'string' || typeof payload.secret !== 'string') {
    return null
  }
  let realm
  try {
    realm = normalizeRealm(payload.realm)
  } catch {
    return null
  }
  if (realm !== payload.realm || payload.secret === '' || CONTROL_RE.test(payload.username) || CONTROL_RE.test(payload.secret)) {
    return null
  }
  return { realm, username: payload.username, secret: payload.secret }
}

function requireService(service) {
  if (service === null || service === undefined
    || typeof service.listRecords !== 'function'
    || typeof service.readRecord !== 'function'
    || typeof service.modifyRecord !== 'function'
    || typeof service.deleteRecord !== 'function') {
    throw new GitQueryError('credentials-unavailable', 'The DSH credential store is not available in this profile.')
  }
  return service
}

/** Safe list for configuration UIs: never includes the secret. */
export async function listRealmCredentials(service) {
  if (service === null || service === undefined
    || typeof service.listRecords !== 'function'
    || typeof service.readRecord !== 'function') {
    return { supported: false, items: [] }
  }
  let entries
  try {
    entries = await service.listRecords()
  } catch {
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
  }
  const prefix = CREDENTIAL_SCOPE + '/'
  const items = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    const key = typeof entry?.key === 'string' ? entry.key : ''
    if (!key.startsWith(prefix)) continue
    const id = key.slice(prefix.length)
    if (!KEY_ID_RE.test(id)) continue
    let record
    try {
      record = await service.readRecord(key)
    } catch {
      throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
    }
    const safe = safeRecord(record)
    if (safe === null || credentialIdForRealm(safe.realm) !== id) continue
    items.push({ id, realm: safe.realm, username: safe.username, hasSecret: true })
  }
  items.sort((left, right) => left.realm.localeCompare(right.realm))
  return { supported: true, items }
}

/**
 * Create or update a realm credential. An empty `secret` is accepted only
 * when the realm already has a valid stored record (keep the existing value).
 */
export async function saveRealmCredential(service, input) {
  requireService(service)
  const realm = normalizeRealm(input?.realm)
  const username = normalizeUsername(input?.username)
  const supplied = typeof input?.secret === 'string' ? input.secret : ''
  const id = credentialIdForRealm(realm)
  const key = CREDENTIAL_SCOPE + '/' + id
  let wrote = false
  let written = null
  try {
    written = await service.modifyRecord(key, async (current) => {
      let secret = supplied
      if (secret === '') {
        const previous = safeRecord(current)
        if (previous === null || previous.realm !== realm) {
          throw new GitQueryError('invalid-secret', 'Enter a token or password.')
        }
        secret = previous.secret
      }
      validateSecret(secret, true)
      wrote = true
      return { kind: 'grant', payload: { version: 1, realm, username, secret } }
    })
  } catch (error) {
    if (error instanceof GitQueryError) throw error
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not save this credential.')
  }
  if (!wrote) {
    throw new GitQueryError('credentials-failed', 'The DSH credential store did not save this credential.')
  }
  const safe = safeRecord(written)
  if (safe === null) {
    throw new GitQueryError('credentials-failed', 'The DSH credential store returned an unexpected record.')
  }
  return { id, realm: safe.realm, username: safe.username, hasSecret: true }
}

export async function deleteRealmCredential(service, id) {
  requireService(service)
  const key = credentialRecordKey(id)
  try {
    await service.deleteRecord(key)
  } catch {
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not remove this credential.')
  }
  return { id }
}

/**
 * Host-only lookup used just before a network Git command. Returns the secret
 * to the caller in memory; never expose this result through an RPC response.
 * @returns {Promise<{username: string, secret: string}|undefined>}
 */
export async function credentialForRealm(service, realm) {
  requireService(service)
  let canonical
  try {
    canonical = normalizeRealm(realm)
  } catch {
    return undefined
  }
  const key = CREDENTIAL_SCOPE + '/' + credentialIdForRealm(canonical)
  let record
  try {
    record = await service.readRecord(key)
  } catch {
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
  }
  const safe = safeRecord(record)
  if (safe === null || safe.realm !== canonical) return undefined
  return { username: safe.username, secret: safe.secret }
}
