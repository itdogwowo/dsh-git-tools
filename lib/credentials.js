/**
 * Host-side HTTPS credentials for the Git workbench.
 *
 * A credential has a user-facing label, an HTTPS realm (host plus optional
 * non-default port), a username and a write-only secret. Values live only as
 * DSH credential records owned by this plugin:
 *
 *   - new records: `dsh-git-tools/cred-<random 20 hex>`, payload
 *     `{ version: 2, label, realm, username, secret }`;
 *   - legacy realm records: `dsh-git-tools/realm-<sha256(realm)[0:20]>`,
 *     payload version 1 (still listed, editable and usable, never migrated
 *     automatically so a failed write cannot lose a secret).
 *
 * The Host never sends a secret to the browser and never writes it to Git
 * config or repository files. Multiple credentials may target the same realm;
 * choosing one is handled by the default/project selection layer.
 */
import { createHash, randomBytes } from 'node:crypto'
import { GitQueryError } from './git.js'

export const CREDENTIAL_SCOPE = 'dsh-git-tools'

/** Valid credential record ids: new `cred-*` or legacy `realm-*`. */
export const CREDENTIAL_ID_RE = /^(?:realm|cred)-[a-f0-9]{20}$/

const MAX_LABEL_LENGTH = 80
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

/**
 * Validate the optional human-friendly label for one credential.
 * @param {unknown} value
 * @returns {string} trimmed label, or `''` when omitted.
 */
export function normalizeCredentialLabel(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new GitQueryError('invalid-label', 'Enter a credential name up to 80 characters.')
  }
  const label = value.trim()
  if (label.length > MAX_LABEL_LENGTH || CONTROL_RE.test(label)) {
    throw new GitQueryError('invalid-label', 'Enter a credential name up to 80 characters without control characters.')
  }
  return label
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

/** Stable, grammar-safe legacy DSH record id for one realm. */
export function credentialIdForRealm(realm) {
  const digest = createHash('sha256').update(realm, 'utf8').digest('hex')
  return 'realm-' + digest.slice(0, 20)
}

/** A fresh id for a credential that may share a realm with another one. */
function newCredentialId() {
  return 'cred-' + randomBytes(10).toString('hex')
}

export function credentialRecordKey(id) {
  if (typeof id !== 'string' || !CREDENTIAL_ID_RE.test(id)) {
    throw new GitQueryError('bad-input', 'The credential id is not valid.')
  }
  return CREDENTIAL_SCOPE + '/' + id
}

function safeRecord(record) {
  if (record === null || record === undefined || record.kind !== 'grant') return null
  const payload = record.payload
  if (payload === null || typeof payload !== 'object') return null
  if (payload.version !== 1 && payload.version !== 2) return null
  if (typeof payload.realm !== 'string' || typeof payload.username !== 'string' || typeof payload.secret !== 'string') {
    return null
  }
  let label = ''
  if (payload.version === 2) {
    if (typeof payload.label !== 'string') return null
    label = payload.label
    if (label.length > MAX_LABEL_LENGTH || CONTROL_RE.test(label)) return null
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
  return { label, realm, username: payload.username, secret: payload.secret }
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

function sortRecords(records) {
  return records.sort((left, right) => left.realm.localeCompare(right.realm)
    || left.label.localeCompare(right.label)
    || left.username.localeCompare(right.username)
    || left.id.localeCompare(right.id))
}

/**
 * Read every valid credential record (including secrets) for Host-only use.
 * Never return this list to the browser.
 * @param {object} service - DSH credential service.
 * @returns {Promise<Array<{id: string, label: string, realm: string, username: string, secret: string}>>}
 */
async function readCredentialRecords(service) {
  requireService(service)
  let entries
  try {
    entries = await service.listRecords()
  } catch {
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
  }
  const prefix = CREDENTIAL_SCOPE + '/'
  const records = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    const key = typeof entry?.key === 'string' ? entry.key : ''
    if (!key.startsWith(prefix)) continue
    const id = key.slice(prefix.length)
    if (!CREDENTIAL_ID_RE.test(id)) continue
    let record
    try {
      record = await service.readRecord(key)
    } catch {
      throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
    }
    const safe = safeRecord(record)
    if (safe === null) continue
    // Legacy realm ids are deterministic; a mismatched legacy record is corrupt.
    if (id.startsWith('realm-') && credentialIdForRealm(safe.realm) !== id) continue
    records.push({ id, ...safe })
  }
  return sortRecords(records)
}

/** Safe list for configuration UIs: never includes the secret. */
export async function listRealmCredentials(service) {
  if (service === null || service === undefined
    || typeof service.listRecords !== 'function'
    || typeof service.readRecord !== 'function') {
    return { supported: false, items: [] }
  }
  const records = await readCredentialRecords(service)
  return {
    supported: true,
    items: records.map((record) => ({
      id: record.id,
      label: record.label,
      realm: record.realm,
      username: record.username,
      hasSecret: true,
    })),
  }
}

/**
 * Create or update a credential.
 *
 * - Without `id`, a new credential is created with its own id, so several
 *   credentials may share one realm.
 * - With `id`, that credential is edited in place. The realm is read-only while
 *   editing; an empty `secret` keeps the existing stored secret.
 */
export async function saveRealmCredential(service, input) {
  requireService(service)
  const realm = normalizeRealm(input?.realm)
  const username = normalizeUsername(input?.username)
  const label = normalizeCredentialLabel(input?.label)
  const supplied = typeof input?.secret === 'string' ? input.secret : ''
  const requestedId = input?.id === undefined || input?.id === null || input?.id === ''
    ? null
    : input.id

  let id
  if (requestedId !== null) {
    if (typeof requestedId !== 'string' || !CREDENTIAL_ID_RE.test(requestedId)) {
      throw new GitQueryError('bad-input', 'The credential id is not valid.')
    }
    id = requestedId
    let current
    try {
      current = await service.readRecord(CREDENTIAL_SCOPE + '/' + id)
    } catch {
      throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
    }
    const previous = safeRecord(current)
    if (previous === null) {
      throw new GitQueryError('credential-not-found', 'That credential no longer exists.')
    }
    if (previous.realm !== realm) {
      throw new GitQueryError('realm-mismatch', 'The realm cannot be changed while editing; add a new credential for another host.')
    }
  } else {
    for (let attempt = 0; attempt < 4 && id === undefined; attempt += 1) {
      const candidate = newCredentialId()
      let existing
      try {
        existing = await service.readRecord(CREDENTIAL_SCOPE + '/' + candidate)
      } catch {
        throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
      }
      if (existing === undefined || existing === null) id = candidate
    }
    if (id === undefined) {
      throw new GitQueryError('credentials-failed', 'The DSH credential store could not allocate a new credential id.')
    }
  }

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
      return { kind: 'grant', payload: { version: 2, label, realm, username, secret } }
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
  return {
    id,
    label: safe.label,
    realm: safe.realm,
    username: safe.username,
    hasSecret: true,
  }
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
 * Pick which stored credential should answer one HTTPS realm for a network
 * operation. Host-only; returns `{username, secret}` in memory or undefined.
 *
 * Priority:
 *   1. project override for this realm (`'none'` disables plugin credentials);
 *   2. the default credential, when its realm equals this realm;
 *   3. the only stored credential for this realm;
 *   4. no plugin credential (the caller falls back to Git's own helpers).
 *
 * A credential is never used for a realm other than its own, so a selection
 * made for another host cannot leak its token to this one.
 * @param {Array<{id: string, label: string, realm: string, username: string, secret: string}>} records
 * @param {string} realm canonical HTTPS realm.
 * @param {{override?: string|null, defaultCredentialId?: string|null}} [selection]
 */
export function selectCredentialForRealm(records, realm, selection = {}) {
  if (!Array.isArray(records)) return undefined
  const override = selection?.override
  if (override === 'none') return undefined
  const matching = records.filter((row) => row.realm === realm)
  const pick = (id) => matching.find((row) => row.id === id)
  if (typeof override === 'string') {
    const chosen = pick(override)
    if (chosen !== undefined) return { username: chosen.username, secret: chosen.secret }
  }
  const defaultId = selection?.defaultCredentialId
  if (typeof defaultId === 'string') {
    const chosen = pick(defaultId)
    if (chosen !== undefined) return { username: chosen.username, secret: chosen.secret }
  }
  if (matching.length === 1) return { username: matching[0].username, secret: matching[0].secret }
  return undefined
}

/**
 * Host-only lookup used just before a network Git command. Reads the stored
 * credentials and resolves one for the realm without ever exposing secrets.
 */
export async function resolveCredentialForRealm(service, realm, selection = {}) {
  requireService(service)
  let canonical
  try {
    canonical = normalizeRealm(realm)
  } catch {
    return undefined
  }
  const records = await readCredentialRecords(service)
  return selectCredentialForRealm(records, canonical, selection)
}

/**
 * Legacy single-credential lookup retained for compatibility and tests.
 * Prefer `resolveCredentialForRealm` with default/project selection.
 */
export async function credentialForRealm(service, realm) {
  requireService(service)
  let canonical
  try {
    canonical = normalizeRealm(realm)
  } catch {
    return undefined
  }
  const records = await readCredentialRecords(service)
  return selectCredentialForRealm(records, canonical, {})
}

export { sortRecords }
