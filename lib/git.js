/**
 * Git queries and safe local mutations for one repository work tree.
 *
 * Every command is a fixed argv array (never a shell string), runs with
 * optional locks disabled, and is bounded by a timeout and an output cap.
 * Read-only queries never refresh the index. Mutations only touch paths that
 * are present in the current git status, validate branch and upstream inputs,
 * never force-push, never reset --hard, and never read credential-helper
 * stores. A stored DSH HTTPS realm record may be handed to Git through a
 * temporary, host-and-protocol-checked helper in the child environment.
 * Error text is redacted before it leaves this module.
 */
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename, resolve as resolvePath } from 'node:path'

export const COMMIT_LIMIT = 60
export const FILE_LIMIT = 200
export const DIFF_CHAR_LIMIT = 200_000
export const REF_LIMIT = 500

const GIT_TIMEOUT_MS = 8000
const MAX_GIT_BUFFER = 4 * 1024 * 1024
const MUTATION_TIMEOUT_MS = 30_000
const NETWORK_TIMEOUT_MS = 60_000
const MAX_ACTION_PATHS = 200
const MAX_COMMIT_MESSAGE = 10_000
const MAX_BRANCH_LENGTH = 255

const STRIPPED_GIT_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
  'GIT_CEILING_DIRECTORIES',
  'GIT_DISCOVERY_ACROSS_FILESYSTEM',
  'GIT_PAGER',
]

// Commit fields cannot contain NUL, so it is a safe field separator. Formats
// spell it as `%x00` (argv cannot contain NUL); parsers see real NUL bytes.
// This prevents a crafted subject/author from spoofing signature/ref fields.
const SIG_SEP = '\x00'

/** An expected, user-visible Git query failure with a stable code. */
export class GitQueryError extends Error {
  /**
   * @param {string} code - machine-readable error code for the RPC layer.
   * @param {string} message - human-readable explanation.
   */
  constructor(code, message) {
    super(message)
    this.name = 'GitQueryError'
    this.code = code
  }
}

function gitEnv() {
  const env = { ...process.env }
  for (const key of STRIPPED_GIT_ENV) delete env[key]
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_PAGER: 'cat',
    GIT_LITERAL_PATHSPECS: '1',
    LC_ALL: 'C',
  }
}

/**
 * Run one bounded git command without a shell.
 * @param {string} cwd - directory passed to `git -C`.
 * @param {string[]} args - git arguments, already split.
 * @param {{ timeout?: number, maxBuffer?: number, acceptExitCodes?: number[] }} [options]
 */
function runGit(cwd, args, options = {}) {
  const accept = new Set(options.acceptExitCodes ?? [0])
  return new Promise((resolvePromise) => {
    execFile(
      'git',
      ['--no-optional-locks', '--no-pager', '-C', cwd, ...args],
      {
        cwd,
        env: { ...gitEnv(), ...(options.env ?? {}) },
        timeout: options.timeout ?? GIT_TIMEOUT_MS,
        maxBuffer: options.maxBuffer ?? MAX_GIT_BUFFER,
        encoding: 'utf8',
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = typeof stdout === 'string' ? stdout : String(stdout ?? '')
        const err = typeof stderr === 'string' ? stderr : String(stderr ?? '')
        if (error === null) {
          resolvePromise({ ok: true, stdout: out, stderr: err, exitCode: 0 })
          return
        }
        const exitCode = typeof error.code === 'number' ? error.code : null
        if (exitCode !== null && accept.has(exitCode)) {
          resolvePromise({ ok: true, stdout: out, stderr: err, exitCode })
          return
        }
        let code = 'git-failed'
        if (error.code === 'ENOENT') code = 'git-missing'
        else if (error.killed || error.signal === 'SIGTERM') code = 'timeout'
        else if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') code = 'max-buffer'
        resolvePromise({
          ok: false,
          code,
          exitCode,
          stdout: out,
          stderr: err,
          message: typeof error.message === 'string' ? error.message : String(error),
        })
      },
    )
  })
}

function firstLine(text) {
  return String(text ?? '').split(/\r?\n/).find((line) => line.trim() !== '')?.trim() ?? ''
}

function queryError(result) {
  if (result.code === 'git-missing') {
    return new GitQueryError('git-not-found', 'Git is not installed or is not on PATH for the Host process.')
  }
  if (result.code === 'timeout') {
    return new GitQueryError('timeout', 'Git took too long to answer.')
  }
  if (result.code === 'max-buffer') {
    return new GitQueryError('output-too-large', 'Git produced more output than this panel accepts.')
  }
  return new GitQueryError('git-failed', redactRemoteUrls(firstLine(result.stderr) || result.message || 'git failed'))
}

const REDACTED_REMOTE = '<redacted-remote>'
const REDACTED_PATH = '<redacted-path>'

/**
 * Remove remote URLs, credentials, and local remote paths from error text.
 * Scheme URLs and scp-like remotes become `<redacted-remote>`; local paths
 * become `<redacted-path>`. Everything else is left untouched.
 * @param {string} text
 * @returns {string}
 */
export function redactRemoteUrls(text) {
  let value = String(text ?? '')
  const quotedTarget = (body) => {
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(body)) return REDACTED_REMOTE
    if (/^(?:[A-Za-z]:[\\/]|\\\\|\/|\.{1,2}[\\/])/.test(body)) return REDACTED_PATH
    if (/^(?:[^\s@'"<>()/\\:]+@)?(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:]+\]):[^\s'"<>]+$/.test(body)) {
      return REDACTED_REMOTE
    }
    return null
  }
  // Git quotes paths with spaces or special characters. Consume whole quoted
  // spans (including Git's `'\\''` escaping) before the token-based rules so a
  // path such as `C:\Program Files\repo` cannot leak its suffix.
  value = value.replace(/'((?:[^']|'\\'')*)'/g, (match, body) => {
    const target = quotedTarget(body.replace(/'\\''/g, "'"))
    return target === null ? match : `'${target}'`
  })
  value = value.replace(/"([^"]*)"/g, (match, body) => {
    const target = quotedTarget(body)
    return target === null ? match : `"${target}"`
  })
  // Explicit-scheme URLs: https://, ssh://, git://, file://, and friends.
  value = value.replace(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s'"<>`]+/g, REDACTED_REMOTE)
  // Absolute, UNC, and dot-relative local paths (local remotes use these too).
  // This runs before the scp-like rule below so Windows drive paths are not
  // mislabeled as `<redacted-remote>`.
  value = value.replace(
    /(^|[\s'"(\[=])(?:[A-Za-z]:[\\/]|\\\\|\/|\.{1,2}[\\/])[^\s'"<>]+/g,
    (_match, prefix) => `${prefix}${REDACTED_PATH}`,
  )
  // SCP-like remotes (user@host:path or host:path). This also catches Windows
  // drive-letter paths that were not already handled above.
  value = value.replace(
    /(^|[\s'"(\[=])(?:[^\s@'"<>()/\\:]+@)?(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:]+\]):[^\s'"<>]+/g,
    (_match, prefix) => `${prefix}${REDACTED_REMOTE}`,
  )
  // Git sometimes quotes a relative remote path in a known error phrasing.
  value = value.replace(
    /(failed to push some refs to|unable to access|repository)\s+'(?!<redacted-)[^']*'/gi,
    (_match, lead) => `${lead} '${REDACTED_REMOTE}'`,
  )
  value = value.replace(
    /'(?!<redacted-)[^']*'(?=\s+does not appear to be a git repository)/gi,
    `'${REDACTED_REMOTE}'`,
  )
  return value
}

function stripTrailingNewline(text) {
  return text.replace(/[\r\n]+$/, '')
}

function clampInt(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.trunc(value))) : fallback
}

/**
 * Resolve the repository root that contains `cwd`.
 * Never throws: the result is a normal state or an error payload.
 * @returns {Promise<{state:'ok', root:string, name:string} | {state:'not-git'} | {state:'error', error:{code:string,message:string}}>}
 */
export async function resolveRepository(cwd) {
  if (typeof cwd !== 'string' || cwd.trim() === '') {
    return { state: 'error', error: { code: 'bad-input', message: 'This Session has no working directory.' } }
  }
  try {
    const info = await stat(cwd)
    if (!info.isDirectory()) {
      return { state: 'error', error: { code: 'cwd-unavailable', message: 'The Session working directory is not a directory.' } }
    }
  } catch {
    return { state: 'error', error: { code: 'cwd-unavailable', message: 'The Session working directory does not exist.' } }
  }
  const result = await runGit(cwd, ['rev-parse', '--show-toplevel'])
  if (result.ok) {
    const reportedRoot = stripTrailingNewline(result.stdout)
    if (reportedRoot === '') {
      return { state: 'error', error: { code: 'git-failed', message: 'Git did not return a repository root.' } }
    }
    // Git reports Windows roots with forward slashes (`C:/...`). Normalize so
    // every caller and comparison sees the same native absolute path.
    const root = resolvePath(reportedRoot)
    return { state: 'ok', root, name: basename(root) || root }
  }
  const text = `${result.stderr}\n${result.message ?? ''}`.toLowerCase()
  if (text.includes('not a git repository') || text.includes('must be run in a work tree')) {
    return { state: 'not-git' }
  }
  if (result.code === 'git-missing' || result.code === 'timeout' || result.code === 'max-buffer') {
    const mapped = queryError(result)
    return { state: 'error', error: { code: mapped.code, message: mapped.message } }
  }
  if (text.includes('cannot change to') || text.includes('no such file or directory')) {
    return { state: 'error', error: { code: 'cwd-unavailable', message: redactRemoteUrls(firstLine(result.stderr)) } }
  }
  return {
    state: 'error',
    error: {
      code: 'git-failed',
      message: redactRemoteUrls(firstLine(result.stderr) || firstLine(result.message) || 'git failed'),
    },
  }
}

/* ------------------------------ parsers ------------------------------ */

/** Return the substring after the n-th single-space separator, or null. */
function afterNthSpace(record, count) {
  let at = -1
  for (let index = 0; index < count; index += 1) {
    at = record.indexOf(' ', at + 1)
    if (at < 0) return null
  }
  return record.slice(at + 1)
}

function trackedEntry(xy, path, extra = {}) {
  return {
    path,
    origPath: null,
    x: xy[0] ?? '.',
    y: xy[1] ?? '.',
    untracked: false,
    conflict: false,
    ...extra,
  }
}

/**
 * Parse `git status --porcelain=v2 --branch -z` output.
 * Records are NUL-separated, so paths keep spaces and newlines verbatim.
 */
export function parsePorcelainV2(text) {
  const branch = { oid: null, head: null, upstream: null, ahead: 0, behind: 0 }
  const files = []
  const records = String(text ?? '').split('\0')

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (record === '') continue

    if (record[0] === '#') {
      if (record.startsWith('# branch.oid ')) {
        const value = record.slice('# branch.oid '.length).trim()
        branch.oid = value === '(initial)' ? null : value
      } else if (record.startsWith('# branch.head ')) {
        const value = record.slice('# branch.head '.length).trim()
        branch.head = value === '(detached)' ? null : value
      } else if (record.startsWith('# branch.upstream ')) {
        branch.upstream = record.slice('# branch.upstream '.length).trim() || null
      } else if (record.startsWith('# branch.ab ')) {
        const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(record)
        if (match !== null) {
          branch.ahead = Number(match[1])
          branch.behind = Number(match[2])
        }
      }
      continue
    }

    const kind = record[0]
    if (kind === '1') {
      const path = afterNthSpace(record, 8)
      if (path !== null) files.push(trackedEntry(record.slice(2, 4), path))
    } else if (kind === '2') {
      const path = afterNthSpace(record, 9)
      const origPath = records[index + 1]
      index += 1
      if (path !== null && origPath !== undefined) {
        files.push(trackedEntry(record.slice(2, 4), path, { origPath }))
      }
    } else if (kind === 'u') {
      const path = afterNthSpace(record, 10)
      if (path !== null) {
        files.push(trackedEntry(record.slice(2, 4), path, { conflict: true }))
      }
    } else if (kind === '?') {
      const path = record.slice(2)
      if (path !== '') {
        files.push({ path, origPath: null, x: '?', y: '?', untracked: true, conflict: false })
      }
    }
    // '!' (ignored) entries are not requested.
  }

  return { branch, files }
}

/**
 * Parse `git diff --numstat -z` / `git show --numstat -z` output.
 * A rename entry is `add\tdel\t\0old\0new\0`.
 */
export function parseNumstatZ(text) {
  const tokens = String(text ?? '').split('\0')
  const entries = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === '') continue
    const firstTab = token.indexOf('\t')
    const secondTab = token.indexOf('\t', firstTab + 1)
    if (firstTab < 0 || secondTab < 0) continue
    const addText = token.slice(0, firstTab)
    const delText = token.slice(firstTab + 1, secondTab)
    const binary = addText === '-' || delText === '-'
    let path = token.slice(secondTab + 1)
    let origPath = null
    if (path === '') {
      origPath = tokens[index + 1] ?? null
      path = tokens[index + 2] ?? ''
      index += 2
    }
    if (path === '') continue
    entries.push({
      path,
      origPath,
      additions: binary ? null : Number(addText),
      deletions: binary ? null : Number(delText),
      binary,
    })
  }
  return entries
}

/**
 * Parse `git show --name-status -z` output.
 * Rename/copy entries are `R100\0old\0new\0`.
 */
export function parseNameStatusZ(text) {
  const tokens = String(text ?? '').split('\0')
  const entries = []
  let index = 0
  while (index < tokens.length) {
    const status = tokens[index]
    index += 1
    if (status === '') continue
    const code = status[0]
    if ((code === 'R' || code === 'C') && index + 1 < tokens.length) {
      const origPath = tokens[index]
      const path = tokens[index + 1]
      index += 2
      entries.push({ status: code, score: status.slice(1), path, origPath })
    } else if (index < tokens.length) {
      const path = tokens[index]
      index += 1
      entries.push({ status: code, score: '', path, origPath: null })
    }
  }
  return entries
}

/** Normalize the single-character `%G?` signature field. */
export function normalizeSignatureStatus(value) {
  const char = String(value ?? '').trim().charAt(0)
  return /^[GBUXYREN?]$/.test(char) ? char : 'N'
}

function commitFromLogFields(fields) {
  const [hash, shortHash, authorName, authorEmail, authoredAt, subject, signature, signer, decoration, parents] = fields
  return {
    hash,
    shortHash,
    authorName,
    authorEmail,
    authoredAt: Number(authoredAt) || 0,
    subject: subject ?? '',
    signature: normalizeSignatureStatus(signature),
    signer: signer ?? '',
    refs: decoration === '' ? [] : decoration.split(', ').filter(Boolean),
    parents: String(parents ?? '').split(' ').filter(Boolean),
  }
}

/** Parse newline-delimited `git log` output whose fields are NUL-separated. */
export function parseLog(text) {
  const commits = []
  for (const record of String(text ?? '').split(/\r?\n/)) {
    if (record === '') continue
    const fields = record.split(SIG_SEP)
    if (fields.length < 10) continue
    commits.push(commitFromLogFields(fields))
  }
  return commits
}

/**
 * Parse `git log --graph --format=<GRAPH_FORMAT>` output.
 * Each commit line carries git's own graph prefix before the field marker;
 * connector-only lines (e.g. `|\\`) are kept as `line` rows so the art stays
 * aligned with the commit rows.
 */
export function parseGraphLog(text) {
  const rows = []
  for (const line of String(text ?? '').split('\n')) {
    if (line === '') continue
    const marker = line.indexOf(SIG_SEP)
    if (marker < 0) {
      rows.push({ type: 'line', prefix: line })
      continue
    }
    const fields = line.slice(marker + 1).split(SIG_SEP)
    if (fields.length < 10) {
      rows.push({ type: 'line', prefix: line.slice(0, marker) })
      continue
    }
    rows.push({ type: 'commit', prefix: line.slice(0, marker), ...commitFromLogFields(fields) })
  }
  return rows
}

/**
 * List every local branch, remote-tracking branch, and tag with the commit
 * it points to. Annotated tags are peeled to their commit. Symbolic refs
 * such as `refs/remotes/origin/HEAD` are aliases and are omitted.
 */
export async function readRefs(root, limit = REF_LIMIT) {
  const result = await runGit(root, [
    'for-each-ref',
    '--format=%(refname)%00%(refname:short)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)%00%(HEAD)%00%(symref)%00%(subject)',
    'refs/heads', 'refs/remotes', 'refs/tags',
  ])
  if (!result.ok) throw queryError(result)

  const branches = []
  const remotes = []
  const tags = []
  let total = 0
  for (const line of result.stdout.split('\n')) {
    if (line === '') continue
    const [fullName, name, objectType, objectId, peeledType, peeledId, head, symref, subject] = line.split('\0')
    if (!fullName || !name || !objectId || symref) continue
    const hash = objectType === 'commit'
      ? objectId
      : objectType === 'tag' && peeledType === 'commit' ? peeledId ?? '' : ''
    if (hash === '') continue
    total += 1
    if (total > limit) continue
    if (fullName.startsWith('refs/heads/')) {
      branches.push({ name, hash, current: head === '*' })
    } else if (fullName.startsWith('refs/remotes/')) {
      remotes.push({ name, hash })
    } else if (fullName.startsWith('refs/tags/')) {
      tags.push({ name, hash, subject: subject ?? '' })
    }
  }
  return { branches, remotes, tags, total, truncated: total > limit }
}

/**
 * Reduce a remote URL to protocol and host. Usernames, tokens, and paths are
 * intentionally discarded so nothing credential-bearing can reach the page.
 */
export function describeRemoteUrl(raw) {
  const value = String(raw ?? '').trim()
  if (value === '') return { protocol: 'other', host: '' }

  try {
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value) || value.startsWith('file:')) {
      const url = new URL(value)
      if (url.protocol === 'file:') return { protocol: 'file', host: '' }
      return {
        protocol: url.protocol.slice(0, -1).toLowerCase(),
        host: url.hostname.replace(/^\[|\]$/g, ''),
      }
    }
  } catch {
    // Fall through to the scp-like and local-path shapes below.
  }

  if (/^[A-Za-z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('.')) {
    return { protocol: 'local', host: '' }
  }

  const scpLike = /^(?:[^@/\\\s]+@)?([^:/\\\s]+):(.*)$/.exec(value)
  if (scpLike !== null) return { protocol: 'ssh', host: scpLike[1] }

  return { protocol: 'other', host: '' }
}

/** Parse `git remote -v` into unique name/protocol/host rows. */
export function parseRemoteList(text) {
  const byName = new Map()
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^(.+?)\t(.+) \((fetch|push)\)$/.exec(line)
    if (match === null) continue
    const [, name, url, direction] = match
    if (direction === 'push' && byName.has(name)) continue
    byName.set(name, { name, ...describeRemoteUrl(url) })
  }
  return [...byName.values()]
}

/** Parse the tab-separated `git config --show-scope --get-all` rows. */
export function parseScopedConfig(text) {
  const rows = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line === '') continue
    const tab = line.indexOf('\t')
    if (tab < 0) rows.push({ scope: 'unknown', value: line })
    else rows.push({ scope: line.slice(0, tab), value: line.slice(tab + 1) })
  }
  return rows
}

/** Parse a Git boolean-ish config string; null means unset or unrecognized. */
export function parseGitBoolean(value) {
  if (value === null || value === undefined) return null
  const text = String(value).trim().toLowerCase()
  if (text === '') return null
  if (['true', 'yes', 'on', '1'].includes(text)) return true
  if (['false', 'no', 'off', '0'].includes(text)) return false
  return null
}

/* ------------------------------ operations ------------------------------ */

const LOG_FIELDS = ['%H', '%h', '%an', '%ae', '%at', '%s', '%G?', '%GS', '%D', '%P']
const LOG_FORMAT = LOG_FIELDS.join('%x00')
const GRAPH_FORMAT = '%x00' + LOG_FIELDS.join('%x00')

const COMMIT_META_FORMAT = [
  '%H', '%h', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%P', '%D', '%s', '%b',
].join('%x00')

/** A config key read is "known" when git answered, including its exit-1 "unset". */
function configRead(result) {
  if (result.ok) return { known: true, value: result.stdout.trim() }
  if (result.code === 'git-failed' && result.exitCode === 1) return { known: true, value: null }
  return { known: false, value: null }
}

function noConfigEntries(result) {
  return result.ok || (result.code === 'git-failed' && result.exitCode === 1)
}

/**
 * Show only a credential helper's executable name. Arguments can contain
 * credential-store paths or tokens, and inline `!command` helpers are shell
 * programs; neither is safe or useful to echo into the page.
 */
export function helperDisplayName(value) {
  const raw = String(value ?? '').trim()
  if (raw === '') return ''
  if (raw.startsWith('!')) return '(inline shell helper)'
  const quoted = /^(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(raw)
  const first = quoted === null ? raw : (quoted[1] ?? quoted[2] ?? quoted[3] ?? raw)
  const base = first.split(/[\\/]/).filter(Boolean).pop() ?? first
  return base
}

async function readAuth(root) {
  const [helpersRes, gpgSignRes, formatRes, signingKeyRes, allowedSignersRes, remotesRes] = await Promise.all([
    runGit(root, ['config', '--show-scope', '--get-all', 'credential.helper']),
    runGit(root, ['config', '--get', 'commit.gpgsign']),
    runGit(root, ['config', '--get', 'gpg.format']),
    runGit(root, ['config', '--get', 'user.signingkey']),
    runGit(root, ['config', '--get', 'gpg.ssh.allowedSignersFile']),
    runGit(root, ['remote', '-v']),
  ])

  const helpersKnown = noConfigEntries(helpersRes)
  const remotesKnown = remotesRes.ok
  const gpgSign = configRead(gpgSignRes)
  const format = configRead(formatRes)
  const signingKey = configRead(signingKeyRes)
  const allowedSigners = configRead(allowedSignersRes)
  const signingKnown = gpgSign.known && format.known && signingKey.known && allowedSigners.known

  const helpers = helpersKnown
    ? parseScopedConfig(helpersRes.ok ? helpersRes.stdout : '')
      .map((row) => ({ scope: row.scope, value: helperDisplayName(row.value) }))
      .filter((row) => row.value !== '')
    : null
  const signing = signingKnown
    ? {
        commitGpgSign: parseGitBoolean(gpgSign.value),
        format: format.value === null || format.value === '' ? 'openpgp' : format.value.toLowerCase(),
        signingKeyConfigured: signingKey.value !== null && signingKey.value !== '',
        allowedSignersConfigured: allowedSigners.value !== null && allowedSigners.value !== '',
      }
    : {
        commitGpgSign: null,
        format: null,
        signingKeyConfigured: null,
        allowedSignersConfigured: null,
      }

  return {
    credentialHelpers: helpers,
    remotes: remotesKnown ? parseRemoteList(remotesRes.stdout) : null,
    signing,
    // A failed read is "unknown", never the same thing as "unset".
    unknown: {
      helpers: !helpersKnown,
      remotes: !remotesKnown,
      signing: !signingKnown,
    },
  }
}

/**
 * Build the first page of Git data for a Session's working directory.
 * Normal repository/not-git outcomes are returned as states; unexpected
 * command failures are returned as `state: 'error'` so the page can retry.
 */
export async function buildSnapshot(cwd, options = {}) {
  const fetchedAt = Date.now()
  const commitLimit = clampInt(options.commitLimit, COMMIT_LIMIT, 1, 100)
  const fileLimit = clampInt(options.fileLimit, FILE_LIMIT, 1, 500)

  try {
    const repo = await resolveRepository(cwd)
    if (repo.state !== 'ok') return { fetchedAt, cwd, ...repo }
    const { root, name } = repo

    const statusRes = await runGit(root, [
      'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all',
    ])
    if (!statusRes.ok) throw queryError(statusRes)
    const parsed = parsePorcelainV2(statusRes.stdout)

    const unborn = parsed.branch.oid === null
    const detached = parsed.branch.head === null
    const head = {
      branch: detached ? null : parsed.branch.head,
      detached,
      unborn,
      oid: parsed.branch.oid,
      shortOid: parsed.branch.oid === null ? null : parsed.branch.oid.slice(0, 7),
    }
    const upstream = parsed.branch.upstream === null
      ? null
      : { name: parsed.branch.upstream, ahead: parsed.branch.ahead, behind: parsed.branch.behind }

    const counts = { staged: 0, modified: 0, untracked: 0, conflicts: 0 }
    for (const file of parsed.files) {
      if (file.untracked) counts.untracked += 1
      else if (file.conflict) counts.conflicts += 1
      else {
        if (file.x !== '.') counts.staged += 1
        if (file.y !== '.') counts.modified += 1
      }
    }

    // Per-file line counts relative to HEAD cover staged and unstaged edits
    // together. An unborn branch has no HEAD, so compare the index instead.
    const numstatArgs = unborn
      ? ['diff', '--cached', '--numstat', '-z']
      : ['diff', 'HEAD', '--numstat', '-z']
    const numstatRes = await runGit(root, numstatArgs)
    const statsByPath = new Map()
    if (numstatRes.ok) {
      for (const stat of parseNumstatZ(numstatRes.stdout)) {
        const previous = statsByPath.get(stat.path)
        if (previous === undefined) statsByPath.set(stat.path, stat)
        else {
          previous.additions = previous.binary || stat.binary ? null : (previous.additions ?? 0) + (stat.additions ?? 0)
          previous.deletions = previous.binary || stat.binary ? null : (previous.deletions ?? 0) + (stat.deletions ?? 0)
          previous.binary = previous.binary || stat.binary
        }
      }
    }

    const files = parsed.files.slice(0, fileLimit).map((file) => {
      const stat = statsByPath.get(file.path)
      return {
        path: file.path,
        origPath: file.origPath,
        x: file.x,
        y: file.y,
        untracked: file.untracked,
        conflict: file.conflict,
        staged: !file.untracked && !file.conflict && file.x !== '.',
        unstaged: !file.untracked && !file.conflict && file.y !== '.',
        additions: stat === undefined ? null : stat.additions,
        deletions: stat === undefined ? null : stat.deletions,
        binary: stat === undefined ? false : stat.binary,
      }
    })

    let commits = []
    let graphRows = []
    let commitTotal = 0
    if (!unborn) {
      const logRes = await runGit(root, [
        'log', '--graph', '--date-order', '-n', String(commitLimit),
        '--no-color', '--no-show-signature', `--format=${GRAPH_FORMAT}`,
        '--branches', '--remotes', '--tags', 'HEAD',
      ])
      if (!logRes.ok) throw queryError(logRes)
      graphRows = parseGraphLog(logRes.stdout)
      commits = graphRows
        .filter((row) => row.type === 'commit')
        .map(({ type, prefix, ...commit }) => commit)

      const countRes = await runGit(root, [
        'rev-list', '--count', '--branches', '--remotes', '--tags', 'HEAD',
      ])
      if (countRes.ok) {
        const count = Number(countRes.stdout.trim())
        if (Number.isSafeInteger(count) && count >= 0) commitTotal = count
      }
      if (commitTotal === 0 && commits.length > 0) commitTotal = commits.length
    }

    const [auth, refs] = await Promise.all([readAuth(root), readRefs(root)])

    return {
      fetchedAt,
      cwd,
      state: 'ok',
      repo: { root, name },
      head,
      upstream,
      changes: {
        counts,
        total: parsed.files.length,
        truncated: parsed.files.length > files.length,
        files,
      },
      commits,
      graphRows,
      refs,
      commitTotal,
      auth,
      limits: { commitLimit, fileLimit, refLimit: REF_LIMIT },
    }
  } catch (error) {
    const payload = error instanceof GitQueryError
      ? { code: error.code, message: error.message }
      : { code: 'git-failed', message: redactRemoteUrls(String(error?.message ?? error)) }
    return { fetchedAt, cwd, state: 'error', error: payload }
  }
}

async function resolveCommit(root, ref) {
  if (typeof ref !== 'string' || !/^[0-9a-f]{4,64}$/i.test(ref)) {
    throw new GitQueryError('bad-input', 'A commit hash is required.')
  }
  const result = await runGit(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
  if (!result.ok) {
    if (result.code === 'git-missing' || result.code === 'timeout' || result.code === 'max-buffer') {
      throw queryError(result)
    }
    throw new GitQueryError('commit-not-found', 'That commit no longer exists in this repository.')
  }
  const oid = result.stdout.trim()
  if (!/^[0-9a-f]{40,64}$/i.test(oid)) {
    throw new GitQueryError('commit-not-found', 'That commit no longer exists in this repository.')
  }
  return oid
}

async function readSignature(root, oid) {
  const result = await runGit(root, [
    'log', '-1', '--show-signature',
    '--format=%x00%H%x00%G?%x00%GS%x00%GK%x00%GF', oid,
  ])
  if (!result.ok) {
    return {
      status: '?',
      signer: '',
      key: '',
      fingerprint: '',
      detail: [],
      error: redactRemoteUrls(firstLine(result.stderr) || result.message || 'signature verification failed'),
    }
  }
  const output = result.stdout
  const separator = output.indexOf('\0')
  const detailText = separator >= 0 ? output.slice(0, separator).trim() : ''
  const fieldsText = (separator >= 0 ? output.slice(separator + 1) : output).replace(/\n+$/, '')
  const fields = fieldsText.split(SIG_SEP)
  return {
    status: normalizeSignatureStatus(fields[1]),
    signer: fields[2] ?? '',
    key: fields[3] ?? '',
    fingerprint: fields[4] ?? '',
    detail: detailText === '' ? [] : detailText.split(/\r?\n/).slice(0, 12),
  }
}

/** Read one commit's metadata, changed files, and signature verification. */
export async function readCommit(root, hash) {
  const oid = await resolveCommit(root, hash)

  const metaRes = await runGit(root, ['show', '-s', `--format=${COMMIT_META_FORMAT}`, oid])
  if (!metaRes.ok) throw queryError(metaRes)
  const fields = stripTrailingNewline(metaRes.stdout).split(SIG_SEP)
  const body = fields.slice(11).join(SIG_SEP)
  const meta = {
    hash: fields[0] ?? oid,
    shortHash: fields[1] ?? oid.slice(0, 7),
    authorName: fields[2] ?? '',
    authorEmail: fields[3] ?? '',
    authoredAt: Number(fields[4]) || 0,
    committerName: fields[5] ?? '',
    committerEmail: fields[6] ?? '',
    committedAt: Number(fields[7]) || 0,
    parents: (fields[8] ?? '').split(' ').filter(Boolean),
    refs: fields[9] === '' ? [] : (fields[9] ?? '').split(', ').filter(Boolean),
    subject: fields[10] ?? '',
    body,
  }

  const [nameStatusRes, numstatRes] = await Promise.all([
    runGit(root, ['show', '--first-parent', '--format=', '--name-status', '-z', oid]),
    runGit(root, ['show', '--first-parent', '--format=', '--numstat', '-z', oid]),
  ])
  if (!nameStatusRes.ok) throw queryError(nameStatusRes)
  if (!numstatRes.ok) throw queryError(numstatRes)

  const statsByPath = new Map(parseNumstatZ(numstatRes.stdout).map((stat) => [stat.path, stat]))
  let totalAdditions = 0
  let totalDeletions = 0
  let totalFiles = 0
  const files = parseNameStatusZ(nameStatusRes.stdout).map((entry) => {
    const stat = statsByPath.get(entry.path)
    if (stat !== undefined && !stat.binary) {
      totalAdditions += stat.additions ?? 0
      totalDeletions += stat.deletions ?? 0
    }
    totalFiles += 1
    return {
      status: entry.status,
      score: entry.score,
      path: entry.path,
      origPath: entry.origPath,
      additions: stat === undefined ? null : stat.additions,
      deletions: stat === undefined ? null : stat.deletions,
      binary: stat === undefined ? false : stat.binary,
    }
  })

  const signature = await readSignature(root, oid)
  return {
    ...meta,
    files,
    stats: { files: totalFiles, additions: totalAdditions, deletions: totalDeletions },
    signature,
  }
}

function safeRelativePath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.length > 4096 || path.includes('\0')) {
    return false
  }
  // Untracked nested repositories and a few gitlinks are reported by status
  // with a trailing slash (`nested/`). Validate the directory part and accept
  // that one trailing delimiter.
  const trimmed = path.replace(/\/+$/, '')
  if (trimmed === '' || trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmed)) return false
  return trimmed.split(/[\\/]/).every((part) => part !== '' && part !== '.' && part !== '..')
}

function makeDiff(text) {
  const truncated = text.length > DIFF_CHAR_LIMIT
  const clipped = truncated ? text.slice(0, DIFF_CHAR_LIMIT) : text
  return {
    text: clipped,
    truncated,
    binary: /^Binary files .* differ\s*$/m.test(clipped),
  }
}

async function readStatus(root) {
  const res = await runGit(root, [
    'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all',
  ])
  if (!res.ok) throw queryError(res)
  return parsePorcelainV2(res.stdout)
}

/**
 * Patch text for one working-tree file, split into the staged, unstaged, and
 * untracked parts that apply. The path must currently be reported by git
 * status; the browser cannot ask for an arbitrary path.
 */
export async function readWorktreeDiff(root, path) {
  if (!safeRelativePath(path)) throw new GitQueryError('bad-path', 'That file path is not valid.')
  const status = await readStatus(root)
  const entry = matchingStatusEntries(status, path)[0]
  if (entry === undefined) {
    throw new GitQueryError('file-not-changed', 'That file is no longer in the working tree changes.')
  }

  const stages = []
  const addStage = (stage, text) => {
    if (text.trim() === '') return
    stages.push({ stage, ...makeDiff(text) })
  }

  if (entry.untracked) {
    // A nested repository / directory entry has no single-file text diff.
    if (!entry.path.endsWith('/')) {
      const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null'
      const res = await runGit(root, [
        'diff', '--no-color', '--no-ext-diff', '--no-index', '--', nullDevice, entry.path,
      ], { acceptExitCodes: [1] })
      if (!res.ok) throw queryError(res)
      addStage('untracked', res.stdout)
    }
  } else if (entry.conflict) {
    const res = await runGit(root, ['diff', '--no-color', '--no-ext-diff', '--cc', '--', entry.path])
    if (res.ok) addStage('conflict', res.stdout)
  } else {
    const pathspec = entry.origPath === null ? [entry.path] : [entry.origPath, entry.path]
    if (entry.x !== '.') {
      const res = await runGit(root, [
        'diff', '--cached', '--no-color', '--no-ext-diff', '--find-renames', '--', ...pathspec,
      ])
      if (!res.ok) throw queryError(res)
      addStage('staged', res.stdout)
    }
    if (entry.y !== '.') {
      const res = await runGit(root, ['diff', '--no-color', '--no-ext-diff', '--', ...pathspec])
      if (!res.ok) throw queryError(res)
      addStage('unstaged', res.stdout)
    }
  }

  return {
    path: entry.path,
    origPath: entry.origPath,
    untracked: entry.untracked,
    conflict: entry.conflict,
    stages,
  }
}

/** Patch text for one file in one commit. */
export async function readCommitDiff(root, hash, path) {
  if (!safeRelativePath(path)) throw new GitQueryError('bad-path', 'That file path is not valid.')
  const oid = await resolveCommit(root, hash)
  const res = await runGit(root, [
    'show', '--first-parent', '--format=', '--no-color', '--no-ext-diff',
    '--find-renames', '--patch', oid, '--', path,
  ])
  if (!res.ok) throw queryError(res)
  return makeDiff(res.stdout)
}

const AI_PATCH_LIMIT = 48_000
const AI_STAT_LIMIT = 6_000
const AI_FILES_LIMIT = 4_000
const AI_DIFF_BUFFER = 2 * 1024 * 1024

/**
 * Read the staged diff for the commit-message assistant. Only the index is
 * inspected; unstaged changes are never included, and the result is capped
 * before it reaches the model.
 * @returns {Promise<{stat: string, statTruncated: boolean, files: string, filesTruncated: boolean, patch: string, patchTruncated: boolean, patchHasHunks: boolean}>}
 */
export async function readStagedDiffForAssistant(root) {
  const changed = await runGit(root, [
    'diff', '--cached', '--quiet', '--no-ext-diff', '--no-textconv',
  ], { timeout: GIT_TIMEOUT_MS, acceptExitCodes: [0, 1] })
  if (!changed.ok) throw queryError(changed)
  if (changed.exitCode === 0) {
    throw new GitQueryError('ai-no-staged', 'Stage some changes before asking for an AI commit message suggestion.')
  }
  const stat = await runGit(root, [
    'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--stat',
  ], { timeout: GIT_TIMEOUT_MS, maxBuffer: 512 * 1024 })
  if (!stat.ok) throw queryError(stat)
  const statText = stat.stdout.trim()
  if (statText === '') {
    throw new GitQueryError('ai-no-staged', 'Stage some changes before asking for an AI commit message suggestion.')
  }
  const diff = await runGit(root, [
    'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=3',
  ], { timeout: 15_000, maxBuffer: AI_DIFF_BUFFER })
  if (!diff.ok) {
    if (diff.code === 'max-buffer' || diff.code === 'output-too-large') {
      throw new GitQueryError('ai-diff-too-large', 'The staged diff is too large for an AI suggestion. Stage fewer files and try again.')
    }
    throw queryError(diff)
  }
  const rawPatch = diff.stdout
  const names = await runGit(root, [
    'diff', '--cached', '--no-color', '--no-ext-diff', '--no-textconv',
    '--name-status', '--find-renames',
  ], { timeout: GIT_TIMEOUT_MS, maxBuffer: 256 * 1024 })
  const filesText = names.ok ? names.stdout.trim() : ''
  return {
    stat: statText.slice(0, AI_STAT_LIMIT),
    statTruncated: statText.length > AI_STAT_LIMIT,
    files: filesText.slice(0, AI_FILES_LIMIT),
    filesTruncated: filesText.length > AI_FILES_LIMIT,
    patch: rawPatch.length > AI_PATCH_LIMIT ? rawPatch.slice(0, AI_PATCH_LIMIT) : rawPatch,
    patchTruncated: rawPatch.length > AI_PATCH_LIMIT,
    patchHasHunks: /^@@ /m.test(rawPatch),
  }
}

/* ------------------------------ mutations ------------------------------ */

const MUTATION_OPTIONS = { timeout: MUTATION_TIMEOUT_MS, maxBuffer: MAX_GIT_BUFFER }
const NETWORK_OPTIONS = { timeout: NETWORK_TIMEOUT_MS, maxBuffer: MAX_GIT_BUFFER }

const OVERWRITE_RE = /would be overwritten|local changes.*overwritten|untracked working tree files.*overwritten|please commit your changes or stash/i
const NOT_FAST_FORWARD_RE = /not possible to fast-forward|cannot fast-forward|can't be fast-forwarded|non-fast-forward|diverging branches|not a fast-forward/i
const PUSH_REJECTED_RE = /\[(?:remote )?rejected\]|failed to push some refs|non-fast-forward|updates were rejected|fetch first|pre-receive hook declined|protected branch|remote: error/i

const COMMIT_ERROR_RULES = [
  [/nothing to commit|nothing added to commit|no changes added to commit|working tree clean/i, 'nothing-to-commit', 'There are no staged changes to commit.'],
  [/author identity unknown|committer identity unknown|empty ident name|unable to auto-detect email|please tell me who you are|invalid ident|no email was given/i, 'identity-missing', 'Git does not know who you are. Configure user.name and user.email first.'],
  [/unmerged|you are in the middle of a merge|cannot do a partial commit/i, 'unmerged-files', 'Resolve the conflicted files before committing.'],
]

const PULL_ERROR_RULES = [
  [OVERWRITE_RE, 'dirty-worktree', 'Local changes would be overwritten by the pull. Commit or stash them before pulling.'],
  [NOT_FAST_FORWARD_RE, 'not-fast-forward', 'This branch has diverged from its upstream and cannot be fast-forwarded.'],
]

const PUSH_ERROR_RULES = [
  [PUSH_REJECTED_RE, 'push-rejected', 'The remote rejected this push. Fetch and integrate the upstream changes before pushing again.'],
]

function isControlText(value) {
  return /[\u0000-\u001f\u007f-\u009f]/.test(value)
}

function appendUnique(list, value) {
  if (!list.includes(value)) list.push(value)
}

function assertActionPaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new GitQueryError('bad-input', 'At least one file path is required.')
  }
  if (paths.length > MAX_ACTION_PATHS) {
    throw new GitQueryError('bad-input', `At most ${MAX_ACTION_PATHS} file paths are allowed at once.`)
  }
  for (const path of paths) {
    if (!safeRelativePath(path)) throw new GitQueryError('bad-path', 'That file path is not valid.')
  }
}

function matchingStatusEntries(status, path) {
  // Prefer the current path. Falling back to origPath is only for callers that
  // look up a rename by its old name; if the old path was recreated (for
  // example as an untracked file), the exact match must win.
  const exact = status.files.filter((entry) => entry.path === path)
  if (exact.length > 0) return exact
  return status.files.filter((entry) => entry.origPath === path)
}

function expandedStatusPaths(entries) {
  const paths = []
  for (const entry of entries) {
    if (entry.origPath !== null) appendUnique(paths, entry.origPath)
    appendUnique(paths, entry.path)
  }
  return paths
}

function redactedGitFailure(result, fallback) {
  return new GitQueryError(
    'git-failed',
    redactRemoteUrls(firstLine(result.stderr) || firstLine(result.message) || fallback),
  )
}

/** Map a failed mutating command to a stable, sanitized error. */
function mappedFailure(result, rules, fallback) {
  if (result.code !== 'git-failed') return queryError(result)
  const text = `${result.stderr}\n${result.stdout}`
  for (const [pattern, code, message] of rules) {
    if (pattern.test(text)) return new GitQueryError(code, message)
  }
  return redactedGitFailure(result, fallback)
}

/**
 * Stage selected files that are currently reported by git status.
 * Renamed entries expand to both their old and new path. At least one matched
 * entry must have something stageable (an untracked/conflicted file or an
 * unstaged working-tree change).
 * @returns {Promise<{paths: string[]}>}
 */
export async function stagePaths(root, paths) {
  assertActionPaths(paths)
  const status = await readStatus(root)
  const entries = []
  for (const requested of paths) {
    const matches = matchingStatusEntries(status, requested)
    if (matches.length === 0) {
      throw new GitQueryError('file-not-changed', 'That file is no longer in the working tree changes.')
    }
    for (const entry of matches) {
      if (entry.untracked || entry.conflict || entry.y !== '.') entries.push(entry)
    }
  }
  if (entries.length === 0) {
    throw new GitQueryError('nothing-to-stage', 'Those files have no unstaged changes to stage.')
  }
  const expanded = expandedStatusPaths(entries)
  // A staged rename already removed `origPath` from the index, so `git add`
  // would reject that old path as unmatched ("did not match any files"). The
  // deletion side is already staged; add only the current (new) path. The
  // returned `paths` still contains both sides of every rename.
  const addPaths = []
  for (const entry of entries) appendUnique(addPaths, entry.path)
  const result = await runGit(root, ['add', '-A', '--', ...addPaths], MUTATION_OPTIONS)
  if (!result.ok) throw queryError(result)
  return { paths: expanded }
}

/**
 * Unstage selected files that currently have staged changes. Renamed entries
 * expand to both their old and new path. On an unborn branch the files are
 * removed from the index instead of reset, leaving the working tree alone.
 * @returns {Promise<{paths: string[]}>}
 */
export async function unstagePaths(root, paths) {
  assertActionPaths(paths)
  const status = await readStatus(root)
  const entries = []
  for (const requested of paths) {
    const matches = matchingStatusEntries(status, requested)
    if (matches.length === 0) {
      throw new GitQueryError('file-not-changed', 'That file is no longer in the working tree changes.')
    }
    const staged = matches.filter((entry) => !entry.conflict && entry.x !== '.')
    if (staged.length === 0) {
      throw new GitQueryError('not-staged', 'That file has no staged changes to unstage.')
    }
    entries.push(...staged)
  }
  const expanded = expandedStatusPaths(entries)
  const result = status.branch.oid === null
    ? await runGit(root, ['rm', '-r', '--cached', '--ignore-unmatch', '--', ...expanded], MUTATION_OPTIONS)
    : await runGit(root, ['reset', '-q', 'HEAD', '--', ...expanded], MUTATION_OPTIONS)
  if (!result.ok) throw queryError(result)
  return { paths: expanded }
}

async function hasOperationState(root) {
  for (const ref of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
    const result = await runGit(root, ['rev-parse', '--verify', '--quiet', ref], { acceptExitCodes: [1] })
    if (!result.ok) throw queryError(result)
    if (result.exitCode === 0) return true
  }
  return false
}

/**
 * Stage everything in the working tree, including deletions and untracked
 * files. Unresolved conflicts must be marked resolved one file at a time, so
 * a single bulk action cannot silently stage conflict markers.
 */
export async function stageAll(root) {
  const status = await readStatus(root)
  if (status.files.some((entry) => entry.conflict)) {
    throw new GitQueryError('unmerged-files', 'Resolve the conflicted files individually before staging everything.')
  }
  const result = await runGit(root, ['add', '-A'], MUTATION_OPTIONS)
  if (!result.ok) throw queryError(result)
  return { all: true }
}

/**
 * Unstage everything, keeping every working-tree file untouched. A bare
 * `git reset HEAD` would also clear an in-progress merge/rebase/cherry-pick,
 * so refuse while any unmerged entries or operation state exist.
 */
export async function unstageAll(root) {
  const status = await readStatus(root)
  if (status.files.some((entry) => entry.conflict) || await hasOperationState(root)) {
    throw new GitQueryError(
      'operation-in-progress',
      'Finish or abort the in-progress merge, rebase, or cherry-pick before unstaging everything.',
    )
  }
  const result = status.branch.oid === null
    ? await runGit(root, ['rm', '-r', '--cached', '--ignore-unmatch', '--', '.'], MUTATION_OPTIONS)
    : await runGit(root, ['reset', '-q', 'HEAD'], MUTATION_OPTIONS)
  if (!result.ok) throw queryError(result)
  return { all: true }
}

/**
 * Create a commit from the staged changes. Amending is allowed without new
 * staged changes, but only when there is an existing HEAD commit.
 * @param {string} root
 * @param {{ message: string, amend?: boolean }} options
 * @returns {Promise<{hash: string, shortHash: string, subject: string, amended: boolean}>}
 */
export async function commitChanges(root, options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new GitQueryError('bad-input', 'A commit message is required.')
  }
  if (typeof options.message !== 'string') {
    throw new GitQueryError('bad-input', 'A commit message is required.')
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(options.message)) {
    throw new GitQueryError('bad-input', 'The commit message contains an invalid control character.')
  }
  if (options.amend !== undefined && typeof options.amend !== 'boolean') {
    throw new GitQueryError('bad-input', 'amend must be a boolean.')
  }
  const message = options.message.trim()
  if (message === '') {
    throw new GitQueryError('bad-input', 'A commit message is required.')
  }
  if (message.length > MAX_COMMIT_MESSAGE) {
    throw new GitQueryError('bad-input', `The commit message must be at most ${MAX_COMMIT_MESSAGE} characters.`)
  }
  const amend = options.amend === true

  const status = await readStatus(root)
  if (status.files.some((entry) => entry.conflict)) {
    throw new GitQueryError('unmerged-files', 'Resolve the conflicted files before committing.')
  }
  const headExists = status.branch.oid !== null
  if (amend) {
    if (!headExists) throw new GitQueryError('nothing-to-commit', 'There is no commit to amend.')
  } else if (!status.files.some((entry) => !entry.untracked && entry.x !== '.')) {
    throw new GitQueryError('nothing-to-commit', 'There are no staged changes to commit.')
  }

  const args = ['commit', '-m', message]
  if (amend) args.push('--amend')
  const result = await runGit(root, args, MUTATION_OPTIONS)
  if (!result.ok) throw mappedFailure(result, COMMIT_ERROR_RULES, 'git commit failed')

  const meta = await runGit(root, ['log', '-1', '--format=%H%x00%h%x00%s', 'HEAD'])
  if (!meta.ok) throw queryError(meta)
  const parts = stripTrailingNewline(meta.stdout).split(SIG_SEP)
  const hash = parts[0] ?? ''
  if (!/^[0-9a-f]{40,64}$/i.test(hash)) {
    throw new GitQueryError('git-failed', 'Git did not return the new commit hash.')
  }
  if (parts.length < 3) {
    throw new GitQueryError('git-failed', 'Git did not return the new commit details.')
  }
  return {
    hash,
    shortHash: parts[1] ?? '',
    subject: parts.slice(2).join(SIG_SEP),
    amended: amend,
  }
}

/** Validate a branch name with `git check-ref-format --branch` plus cheap pre-checks. */
async function validateBranchName(root, branch) {
  if (typeof branch !== 'string' || branch === '') {
    throw new GitQueryError('bad-input', 'A branch name is required.')
  }
  if (branch.length > MAX_BRANCH_LENGTH || branch.startsWith('-') || branch === '(detached)' || isControlText(branch)) {
    throw new GitQueryError('invalid-branch', 'That branch name is not valid.')
  }
  const result = await runGit(root, ['check-ref-format', '--branch', branch])
  if (!result.ok) {
    if (result.code !== 'git-failed') throw queryError(result)
    throw new GitQueryError('invalid-branch', 'That branch name is not valid.')
  }
  if (stripTrailingNewline(result.stdout) !== branch) {
    throw new GitQueryError('invalid-branch', 'That branch name is not valid.')
  }
  return branch
}

async function localBranchExists(root, branch) {
  const result = await runGit(root, [
    'show-ref', '--verify', '--quiet', `refs/heads/${branch}`,
  ], { acceptExitCodes: [1] })
  if (!result.ok) throw queryError(result)
  return result.exitCode === 0
}

function branchSwitchFailure(result, fallback) {
  if (result.code !== 'git-failed') return queryError(result)
  const text = `${result.stderr}\n${result.stdout}`
  if (OVERWRITE_RE.test(text)) {
    return new GitQueryError('dirty-worktree', 'Local changes would be overwritten. Commit or stash them before switching branches.')
  }
  if (/invalid reference|no such branch|branch not found/i.test(text)) {
    return new GitQueryError('branch-not-found', 'That local branch does not exist.')
  }
  return redactedGitFailure(result, fallback)
}

/**
 * Check out an existing local branch. Choosing the current branch is a no-op.
 * A dirty work tree requires `{ confirmDirty: true }`; Git still refuses if
 * uncommitted changes would be overwritten.
 * @returns {Promise<{branch: string, unchanged: boolean}>}
 */
export async function switchBranch(root, branch, options = {}) {
  await validateBranchName(root, branch)
  const status = await readStatus(root)
  if (status.branch.head === branch) return { branch, unchanged: true }
  if (!(await localBranchExists(root, branch))) {
    throw new GitQueryError('branch-not-found', 'That local branch does not exist.')
  }
  const confirmDirty = options !== null && typeof options === 'object' && options.confirmDirty === true
  if (status.files.length > 0 && !confirmDirty) {
    throw new GitQueryError('checkout-needs-confirm', 'The working tree has uncommitted changes. Confirm the switch before continuing.')
  }
  const result = await runGit(root, ['switch', branch], MUTATION_OPTIONS)
  if (!result.ok) throw branchSwitchFailure(result, 'git switch failed')
  return { branch, unchanged: false }
}

/**
 * Create a new local branch and switch to it, optionally from a commit hash.
 * @param {string} root
 * @param {string} branch
 * @param {string|null} [startPoint]
 * @returns {Promise<{branch: string, startPoint: string|null}>}
 */
export async function createBranch(root, branch, startPoint = null) {
  await validateBranchName(root, branch)
  if (await localBranchExists(root, branch)) {
    throw new GitQueryError('branch-exists', 'A local branch with that name already exists.')
  }
  const oid = startPoint === null || startPoint === undefined ? null : await resolveCommit(root, startPoint)
  const args = ['switch', '-c', branch, ...(oid === null ? [] : [oid])]
  const result = await runGit(root, args, MUTATION_OPTIONS)
  if (!result.ok) {
    if (result.code !== 'git-failed') throw queryError(result)
    const text = `${result.stderr}\n${result.stdout}`
    if (OVERWRITE_RE.test(text)) {
      throw new GitQueryError('dirty-worktree', 'Local changes would be overwritten. Commit or stash them before creating that branch.')
    }
    if (/a branch named .* already exists|branch named .* already exists/i.test(text)) {
      throw new GitQueryError('branch-exists', 'A local branch with that name already exists.')
    }
    if (/invalid reference|bad object|not a commit/i.test(text)) {
      throw new GitQueryError('commit-not-found', 'That commit no longer exists in this repository.')
    }
    throw redactedGitFailure(result, 'git switch -c failed')
  }
  return { branch, startPoint: oid }
}

async function readRemoteNames(root) {
  const result = await runGit(root, ['remote'])
  if (!result.ok) throw queryError(result)
  return result.stdout
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line !== '')
}

function safeRemoteName(name) {
  return typeof name === 'string'
    && name !== ''
    && name.length <= MAX_BRANCH_LENGTH
    && !name.startsWith('-')
    && !isControlText(name)
}

/**
 * Environment for one scoped Git credential helper. The secret travels only in
 * the child environment (never in command arguments), and the helper answers
 * Git's `get` only when the requested host matches this realm. A redirect to
 * another host therefore receives no credential.
 */
export function buildCredentialHelperEnv(realm, credential) {
  if (typeof realm !== 'string' || realm === ''
    || credential === null || typeof credential !== 'object'
    || typeof credential.username !== 'string' || credential.username === ''
    || typeof credential.secret !== 'string' || credential.secret === '') return null
  if (isControlText(realm) || isControlText(credential.username) || isControlText(credential.secret)) return null
  const helper = '!f() { [ "$1" = get ] || return 0; host=; proto=; while IFS= read -r line; do case "$line" in host=*) host=${line#host=};; protocol=*) proto=${line#protocol=};; esac; done; host=$(printf "%s" "$host" | tr "[:upper:]" "[:lower:]"); [ "$proto" = https ] && { [ "$host" = "$DSH_GIT_REALM" ] || [ "$host" = "$DSH_GIT_REALM:443" ]; } || return 0; printf "username=%s\\npassword=%s\\n" "$DSH_GIT_USERNAME" "$DSH_GIT_PASSWORD"; }; f'
  return {
    DSH_GIT_REALM: realm.toLowerCase(),
    DSH_GIT_USERNAME: credential.username,
    DSH_GIT_PASSWORD: credential.secret,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'credential.helper',
    GIT_CONFIG_VALUE_1: helper,
  }
}

function httpsRealmOfRemoteUrl(raw) {
  if (typeof raw !== 'string' || raw === '') return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    if (url.password !== '') return null
    return url.host.toLowerCase()
  } catch {
    return null
  }
}

/**
 * When a DSH credential exists for an HTTPS remote's realm, return the
 * child environment that lets Git's credential helper read it. Other
 * protocols and realms without a stored record keep Git's normal helpers.
 */
export async function credentialEnvForRemote(root, remote, direction, credentialLookup) {
  if (typeof credentialLookup !== 'function') return null
  const args = direction === 'push'
    ? ['remote', 'get-url', '--push', remote]
    : ['remote', 'get-url', remote]
  const result = await runGit(root, args)
  if (!result.ok) return null
  const raw = result.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '')
  const realm = httpsRealmOfRemoteUrl(raw)
  if (realm === null) return null
  let credential
  try {
    credential = await credentialLookup(realm)
  } catch (error) {
    if (error instanceof GitQueryError) throw error
    throw new GitQueryError('credentials-failed', 'The DSH credential store could not be read.')
  }
  if (credential === null || credential === undefined) return null
  return buildCredentialHelperEnv(realm, credential)
}

/**
 * List the HTTPS realms this repository's remotes would authenticate to,
 * grouping fetch and push URLs per configured remote. Only the realm and
 * remote name/direction reach the page (no URLs, credentials or paths).
 * @param {string} root repository root.
 * @returns {Promise<Array<{realm: string, remotes: Array<{name: string, directions: string[]}>}>>}
 */
export async function readHttpsRealmTargets(root) {
  const names = await readRemoteNames(root)
  const byRealm = new Map()
  for (const name of names) {
    for (const direction of ['fetch', 'push']) {
      const args = direction === 'push'
        ? ['remote', 'get-url', '--push', name]
        : ['remote', 'get-url', name]
      const result = await runGit(root, args)
      if (!result.ok) continue
      const raw = result.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '')
      const realm = httpsRealmOfRemoteUrl(raw)
      if (realm === null) continue
      let remotes = byRealm.get(realm)
      if (remotes === undefined) {
        remotes = new Map()
        byRealm.set(realm, remotes)
      }
      let remote = remotes.get(name)
      if (remote === undefined) {
        remote = { name, directions: [] }
        remotes.set(name, remote)
      }
      if (!remote.directions.includes(direction)) remote.directions.push(direction)
    }
  }
  return [...byRealm.entries()]
    .map(([realm, remotes]) => ({
      realm,
      remotes: [...remotes.values()]
        .map((remote) => ({
          name: remote.name,
          directions: ['fetch', 'push'].filter((direction) => remote.directions.includes(direction)),
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
    }))
    .sort((left, right) => left.realm.localeCompare(right.realm))
}

/**
 * Fetch from one configured remote, or from every configured remote.
 * @param {string} root
 * @param {string|null} [remote]
 * @param {((realm: string) => Promise<{username: string, secret: string}|undefined>)|undefined} [credentialLookup]
 * @returns {Promise<{remote: string}>}
 */
export async function fetchAll(root, remote = null, credentialLookup = undefined) {
  if (remote !== null && remote !== undefined && !safeRemoteName(remote)) {
    throw new GitQueryError('bad-input', 'A valid remote name is required.')
  }
  const wanted = remote ?? null
  const remotes = await readRemoteNames(root)
  if (remotes.length === 0) {
    throw new GitQueryError('no-remote', 'This repository has no remotes configured.')
  }
  if (wanted !== null && !remotes.includes(wanted)) {
    throw new GitQueryError('no-remote', 'That remote is not configured in this repository.')
  }
  const targets = wanted === null ? remotes : [wanted]
  for (const name of targets) {
    const check = await runGit(root, ['check-ref-format', `refs/remotes/${name}/probe`])
    if (!check.ok) {
      if (check.code !== 'git-failed') throw queryError(check)
      throw new GitQueryError('bad-input', 'That remote name cannot be mapped to a remote-tracking ref.')
    }
    // A repository's `remote.<name>.fetch` can point at local branches (or
    // anywhere else). Use both an explicit refspec confined to
    // refs/remotes/<name>/* and `--refmap` (Git still consults remote.*.fetch
    // for branch mapping otherwise), so fetch cannot move or prune local branches.
    const refspec = `+refs/heads/*:refs/remotes/${name}/*`
    const credentialEnv = await credentialEnvForRemote(root, name, 'fetch', credentialLookup)
    const result = await runGit(root, [
      'fetch', '--prune', '--no-write-fetch-head', `--refmap=${refspec}`, name, refspec,
    ], credentialEnv === null ? NETWORK_OPTIONS : { ...NETWORK_OPTIONS, env: credentialEnv })
    if (!result.ok) throw queryError(result)
  }
  return { remote: wanted ?? 'all' }
}

/**
 * Resolve the current branch's configured upstream. Only remote-tracking
 * upstreams under `refs/heads/` are accepted, so pull/push can name an explicit
 * remote and refspec and never fall back to arbitrary configured refs.
 */
async function resolveUpstream(root) {
  const status = await readStatus(root)
  const branch = status.branch.head
  if (branch === null) {
    throw new GitQueryError('detached-head', 'A branch must be checked out for this operation.')
  }
  if (status.branch.oid === null) {
    throw new GitQueryError('no-upstream', 'This branch has no upstream configured.')
  }

  const remoteRes = await runGit(root, ['config', '--get', `branch.${branch}.remote`])
  const mergeRes = await runGit(root, ['config', '--get', `branch.${branch}.merge`])
  const remoteRead = configRead(remoteRes)
  const mergeRead = configRead(mergeRes)
  if (!remoteRead.known) throw queryError(remoteRes)
  if (!mergeRead.known) throw queryError(mergeRes)
  if (remoteRead.value === null || remoteRead.value === '' || mergeRead.value === null || mergeRead.value === '') {
    throw new GitQueryError('no-upstream', 'This branch has no upstream configured.')
  }

  const remote = remoteRead.value
  const mergeRef = mergeRead.value
  const remotes = await readRemoteNames(root)
  if (!safeRemoteName(remote) || !remotes.includes(remote)) {
    throw new GitQueryError('no-remote', 'The upstream remote for this branch is not configured in this repository.')
  }
  if (!mergeRef.startsWith('refs/heads/') || mergeRef.length > 1024 || isControlText(mergeRef)) {
    throw new GitQueryError('bad-upstream', 'The upstream configuration for this branch is not valid.')
  }
  const check = await runGit(root, ['check-ref-format', mergeRef])
  if (!check.ok) {
    if (check.code !== 'git-failed') throw queryError(check)
    throw new GitQueryError('bad-upstream', 'The upstream configuration for this branch is not valid.')
  }
  return {
    branch,
    remote,
    mergeRef,
    oid: status.branch.oid,
    upstream: `${remote}/${mergeRef.slice('refs/heads/'.length)}`,
  }
}

/**
 * Fast-forward the current branch to its configured upstream. Never merges,
 * rebases, or discards local changes.
 * @returns {Promise<{branch: string, remote: string, upstream: string}>}
 */
export async function pullBranch(root, credentialLookup = undefined) {
  const info = await resolveUpstream(root)
  const credentialEnv = await credentialEnvForRemote(root, info.remote, 'fetch', credentialLookup)
  const result = await runGit(root, [
    'pull', '--ff-only', info.remote, info.mergeRef,
  ], credentialEnv === null ? NETWORK_OPTIONS : { ...NETWORK_OPTIONS, env: credentialEnv })
  if (!result.ok) throw mappedFailure(result, PULL_ERROR_RULES, 'git pull failed')
  return { branch: info.branch, remote: info.remote, upstream: info.upstream }
}

/**
 * Push the current HEAD to the configured upstream with an explicit,
 * non-force refspec (`HEAD:<refs/heads/...>`).
 * @returns {Promise<{branch: string, remote: string, upstream: string}>}
 */
export async function pushBranch(root, expected = null, credentialLookup = undefined) {
  const info = await resolveUpstream(root)
  if (expected !== null && expected !== undefined) {
    if (expected === null || typeof expected !== 'object'
      || typeof expected.branch !== 'string'
      || typeof expected.upstream !== 'string'
      || typeof expected.head !== 'string') {
      throw new GitQueryError('bad-input', 'The push confirmation is incomplete. Review the push again.')
    }
    if (expected.branch !== info.branch || expected.upstream !== info.upstream || expected.head !== info.oid) {
      throw new GitQueryError('plan-changed', 'The repository changed after the push confirmation was opened. Review the push again.')
    }
  }
  const credentialEnv = await credentialEnvForRemote(root, info.remote, 'push', credentialLookup)
  const result = await runGit(root, [
    'push', '--no-follow-tags', '--no-recurse-submodules', '--no-mirror', '--no-force',
    info.remote, `HEAD:${info.mergeRef}`,
  ], credentialEnv === null ? NETWORK_OPTIONS : { ...NETWORK_OPTIONS, env: credentialEnv })
  if (!result.ok) throw mappedFailure(result, PUSH_ERROR_RULES, 'git push failed')
  return { branch: info.branch, remote: info.remote, upstream: info.upstream }
}
