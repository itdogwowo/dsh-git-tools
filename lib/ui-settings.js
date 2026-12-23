/**
 * Host-owned UI preferences for the Git workbench settings screen.
 *
 * DSH's sidebar pin state is memory-only, so the "More" vs "sidebar" placement
 * of the Git workbench settings entry has to be persisted by the plugin. The
 * preference lives under the user's DSH cache directory and survives plugin
 * reloads. The default keeps the low-frequency settings entry folded inside the
 * sidebar's More menu; the settings screen can move it to its own row.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Where the settings screen may put its sidebar launcher. */
export const SIDEBAR_PLACEMENTS = Object.freeze(['more', 'sidebar'])

/** Defaults used when no preference has been stored yet. */
export const DEFAULT_UI_SETTINGS = Object.freeze({ sidebarPlacement: 'more' })

/**
 * Default persistence path, kept beside this plugin's other cache state.
 * @returns absolute path of the UI-settings JSON file.
 */
export function defaultUiSettingsPath() {
  return join(homedir(), '.dsh', 'cache', 'dsh-git-tools', 'ui-settings.json')
}

/**
 * Validate one sidebar placement value.
 * @param value - candidate placement.
 * @param fallback - placement used when the candidate is invalid.
 * @returns `'more'` or `'sidebar'`.
 */
export function normalizeSidebarPlacement(value, fallback = 'more') {
  if (SIDEBAR_PLACEMENTS.includes(value)) return value
  return SIDEBAR_PLACEMENTS.includes(fallback) ? fallback : 'more'
}

/**
 * Validate one UI-settings object, falling back per field.
 * @param raw - stored or posted settings.
 * @param fallback - current settings used for invalid or missing fields.
 * @param warn - receives one message per dropped value.
 * @returns validated settings.
 */
export function normalizeUiSettings(raw, fallback = DEFAULT_UI_SETTINGS, warn = () => {}) {
  const base = { sidebarPlacement: normalizeSidebarPlacement(fallback?.sidebarPlacement) }
  if (raw === undefined || raw === null) return base
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warn('[dsh-git-tools] UI settings must be an object; keeping the current values.')
    return base
  }
  if (raw.sidebarPlacement === undefined) return base
  if (SIDEBAR_PLACEMENTS.includes(raw.sidebarPlacement)) {
    return { sidebarPlacement: raw.sidebarPlacement }
  }
  warn('[dsh-git-tools] sidebarPlacement must be "more" or "sidebar"; keeping the current value.')
  return base
}

/**
 * Own the persisted UI preferences.
 * @param options - storage and diagnostics.
 * @returns manager with load/snapshot/update.
 */
export function createUiSettings(options = {}) {
  const warn = typeof options.warn === 'function' ? options.warn : () => {}
  const settingsPath = options.settingsPath
    ?? join(options.cacheDir ?? join(homedir(), '.dsh', 'cache', 'dsh-git-tools'), 'ui-settings.json')
  const defaults = normalizeUiSettings(options.defaults ?? {}, DEFAULT_UI_SETTINGS, warn)

  let current = defaults
  let loading = null

  const snapshot = () => ({ ...current })

  /** Load persisted overrides once; the default stays in effect until then. */
  const load = async () => {
    if (loading !== null) return await loading
    loading = (async () => {
      try {
        const parsed = JSON.parse(await readFile(settingsPath, 'utf8'))
        current = normalizeUiSettings(parsed, current, warn)
      } catch {
        // First run or unreadable file: keep the safe default.
      }
      return snapshot()
    })()
    return await loading
  }

  /** Merge and persist one partial update; a failed write leaves the in-memory value unchanged. */
  const update = async (patch) => {
    const next = normalizeUiSettings(patch, current, warn)
    await mkdir(dirname(settingsPath), { recursive: true })
    await writeFile(settingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    current = next
    return snapshot()
  }

  return { load, snapshot, update, settingsPath }
}
