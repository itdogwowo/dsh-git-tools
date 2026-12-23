/**
 * Host-owned authentication preferences for the Git workbench.
 *
 *   {
 *     "defaultCredentialId": "cred-…" | null,
 *     "projects": {
 *       "<project key>": { "<realm>": "cred-…" | "realm-…" | "none" }
 *     }
 *   }
 *
 * `defaultCredentialId` is the global fallback credential (only used when its
 * own realm matches the remote). `projects` stores per-repository overrides
 * keyed by a hash of the resolved repository root and then by the HTTPS realm
 * (host plus optional port); `"none"` means Git helpers only for that realm.
 * DSH's own pin state is memory-only, so this lives in the plugin cache.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { CREDENTIAL_ID_RE, normalizeRealm } from './credentials.js'

const PROJECT_KEY_RE = /^[a-f0-9]{24}$/

/** Defaults used when no authentication preference has been stored. */
export const DEFAULT_AUTH_SETTINGS = Object.freeze({
  defaultCredentialId: null,
  projects: Object.freeze({}),
})

/**
 * Stable, non-path-leaking key for one repository root.
 * @param {string} root resolved repository root.
 * @returns {string} 24 hex characters.
 */
export function projectKeyForRoot(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('A repository root is required.')
  }
  let normalized = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (process.platform === 'win32') normalized = normalized.toLowerCase()
  return createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 24)
}

function cloneProjects(projects) {
  const copy = {}
  for (const [projectKey, realms] of Object.entries(projects ?? {})) {
    if (!PROJECT_KEY_RE.test(projectKey) || realms === null || typeof realms !== 'object' || Array.isArray(realms)) continue
    const entry = {}
    for (const [realm, value] of Object.entries(realms)) {
      if (value === 'none' || (typeof value === 'string' && CREDENTIAL_ID_RE.test(value))) entry[realm] = value
    }
    if (Object.keys(entry).length > 0) copy[projectKey] = entry
  }
  return copy
}

/**
 * Validate one auth-settings object, falling back per field.
 * @param raw - stored or posted settings.
 * @param fallback - current settings used for invalid or missing fields.
 * @param warn - receives one message per dropped value.
 */
export function normalizeAuthSettings(raw, fallback = DEFAULT_AUTH_SETTINGS, warn = () => {}) {
  const fallbackDefault = typeof fallback?.defaultCredentialId === 'string' && CREDENTIAL_ID_RE.test(fallback.defaultCredentialId)
    ? fallback.defaultCredentialId
    : null
  const base = { defaultCredentialId: fallbackDefault, projects: cloneProjects(fallback?.projects) }
  if (raw === undefined || raw === null) return base
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warn('[dsh-git-tools] Auth settings must be an object; keeping the current values.')
    return base
  }

  let defaultCredentialId = base.defaultCredentialId
  if (raw.defaultCredentialId === null) {
    defaultCredentialId = null
  } else if (raw.defaultCredentialId !== undefined) {
    if (typeof raw.defaultCredentialId === 'string' && CREDENTIAL_ID_RE.test(raw.defaultCredentialId)) {
      defaultCredentialId = raw.defaultCredentialId
    } else {
      warn('[dsh-git-tools] defaultCredentialId is not a credential id; keeping the current default.')
    }
  }

  let projects = base.projects
  if (raw.projects !== undefined) {
    if (raw.projects === null || typeof raw.projects !== 'object' || Array.isArray(raw.projects)) {
      warn('[dsh-git-tools] projects must be an object; keeping the current overrides.')
    } else {
      const next = {}
      for (const [projectKey, realms] of Object.entries(raw.projects)) {
        if (!PROJECT_KEY_RE.test(projectKey) || realms === null || typeof realms !== 'object' || Array.isArray(realms)) {
          warn('[dsh-git-tools] Ignoring a malformed project credential mapping.')
          continue
        }
        const entry = {}
        for (const [rawRealm, value] of Object.entries(realms)) {
          let realm
          try {
            realm = normalizeRealm(rawRealm)
          } catch {
            warn('[dsh-git-tools] Ignoring an override with an invalid realm.')
            continue
          }
          if (realm !== rawRealm) {
            warn('[dsh-git-tools] Ignoring a non-canonical realm key in project overrides.')
            continue
          }
          if (value === 'none' || (typeof value === 'string' && CREDENTIAL_ID_RE.test(value))) {
            entry[realm] = value
          } else {
            warn('[dsh-git-tools] Ignoring an override with an invalid credential id.')
          }
        }
        if (Object.keys(entry).length > 0) next[projectKey] = entry
      }
      projects = next
    }
  }
  return { defaultCredentialId, projects }
}

/**
 * Own the persisted authentication preferences.
 * @param options - storage and diagnostics.
 */
export function createAuthSettings(options = {}) {
  const warn = typeof options.warn === 'function' ? options.warn : () => {}
  const settingsPath = options.settingsPath
    ?? join(options.cacheDir ?? join(homedir(), '.dsh', 'cache', 'dsh-git-tools'), 'auth-settings.json')
  const defaults = normalizeAuthSettings(options.defaults ?? {}, DEFAULT_AUTH_SETTINGS, warn)

  let current = defaults
  let loading = null

  const snapshot = () => ({
    defaultCredentialId: current.defaultCredentialId,
    projects: Object.fromEntries(Object.entries(current.projects).map(([key, realms]) => [key, { ...realms }])),
  })

  const write = async (next) => {
    await mkdir(dirname(settingsPath), { recursive: true })
    await writeFile(settingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    current = next
    return snapshot()
  }

  const load = async () => {
    if (loading === null) {
      loading = (async () => {
        try {
          const parsed = JSON.parse(await readFile(settingsPath, 'utf8'))
          current = normalizeAuthSettings(parsed, current, warn)
        } catch {
          // Missing or unreadable file: keep the safe empty defaults.
        }
      })()
    }
    await loading
    return snapshot()
  }

  const setDefault = async (id) => {
    const nextId = id === null || id === undefined || id === '' ? null : String(id)
    if (nextId !== null && !CREDENTIAL_ID_RE.test(nextId)) throw new Error('Invalid credential id.')
    if (current.defaultCredentialId === nextId) return snapshot()
    return await write({ defaultCredentialId: nextId, projects: cloneProjects(current.projects) })
  }

  const setProjectOverride = async (projectKey, realm, value) => {
    if (!PROJECT_KEY_RE.test(projectKey)) throw new Error('Invalid project key.')
    const canonical = normalizeRealm(realm)
    const nextValue = value === null || value === undefined || value === '' ? null : value
    if (nextValue !== null && nextValue !== 'none'
      && (typeof nextValue !== 'string' || !CREDENTIAL_ID_RE.test(nextValue))) {
      throw new Error('Invalid credential id.')
    }
    const projects = cloneProjects(current.projects)
    const entry = { ...(projects[projectKey] ?? {}) }
    if (nextValue === null) delete entry[canonical]
    else entry[canonical] = nextValue
    if (Object.keys(entry).length === 0) delete projects[projectKey]
    else projects[projectKey] = entry
    if (JSON.stringify(projects) === JSON.stringify(current.projects)) return snapshot()
    return await write({ defaultCredentialId: current.defaultCredentialId, projects })
  }

  const forgetCredential = async (id) => {
    const key = String(id ?? '')
    let changed = false
    const projects = cloneProjects(current.projects)
    for (const [projectKey, realms] of Object.entries(projects)) {
      for (const [realm, value] of Object.entries(realms)) {
        if (value === key) {
          delete realms[realm]
          changed = true
        }
      }
      if (Object.keys(realms).length === 0) delete projects[projectKey]
    }
    let defaultCredentialId = current.defaultCredentialId
    if (defaultCredentialId === key) {
      defaultCredentialId = null
      changed = true
    }
    if (!changed) return snapshot()
    return await write({ defaultCredentialId, projects })
  }

  return { load, snapshot, setDefault, setProjectOverride, forgetCredential, settingsPath }
}
