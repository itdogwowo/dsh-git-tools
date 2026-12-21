/**
 * Read-only Git queries for one working directory.
 *
 * Every command is a fixed argv array (never a shell string), runs with
 * optional locks disabled, and is bounded by a timeout and an output cap.
 * Nothing in this module writes to the repository or reads credential stores.
 */
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'

export const COMMIT_LIMIT = 60
export const FILE_LIMIT = 200
export const DIFF_CHAR_LIMIT = 200_000
export const REF_LIMIT = 500

const GIT_TIMEOUT_MS = 8000
const MAX_GIT_BUFFER = 4 * 1024 * 1024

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

const SIG_SEP = '\x1f'
const REC_SEP = '\x1e'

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
        env: gitEnv(),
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
  return new GitQueryError('git-failed', firstLine(result.stderr) || result.message || 'git failed')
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
    const root = stripTrailingNewline(result.stdout)
    if (root === '') {
      return { state: 'error', error: { code: 'git-failed', message: 'Git did not return a repository root.' } }
    }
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
    return { state: 'error', error: { code: 'cwd-unavailable', message: firstLine(result.stderr) } }
  }
  return {
    state: 'error',
    error: { code: 'git-failed', message: firstLine(result.stderr) || firstLine(result.message) || 'git failed' },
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
  const [hash, shortHash, authorName, authorEmail, authoredAt, subject, signature, signer, decoration] = fields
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
  }
}

/** Parse `git log` output produced with SIG_SEP / REC_SEP placeholders. */
export function parseLog(text) {
  const records = String(text ?? '').split(REC_SEP)
  const commits = []
  for (const rawRecord of records) {
    const record = rawRecord.replace(/^\n+/, '').replace(/\n+$/, '')
    if (record === '') continue
    const fields = record.split(SIG_SEP)
    if (fields.length < 9) continue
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
    if (fields.length < 9) {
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

const LOG_FIELDS = ['%H', '%h', '%an', '%ae', '%at', '%s', '%G?', '%GS', '%D']
const LOG_FORMAT = LOG_FIELDS.join(SIG_SEP) + REC_SEP
const GRAPH_FORMAT = '%x1f' + LOG_FIELDS.join(SIG_SEP)

const COMMIT_META_FORMAT = [
  '%H', '%h', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%P', '%D', '%s', '%b',
].join(SIG_SEP)

/** A config key read is "known" when git answered, including its exit-1 "unset". */
function configRead(result) {
  if (result.ok) return { known: true, value: result.stdout.trim() }
  if (result.code === 'git-failed' && result.exitCode === 1) return { known: true, value: null }
  return { known: false, value: null }
}

function noConfigEntries(result) {
  return result.ok || (result.code === 'git-failed' && result.exitCode === 1)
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
      .map((row) => ({ scope: row.scope, value: row.value }))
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
      : { code: 'git-failed', message: String(error?.message ?? error) }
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
    '--format=%x00%H%x1f%G?%x1f%GS%x1f%GK%x1f%GF', oid,
  ])
  if (!result.ok) {
    return {
      status: '?',
      signer: '',
      key: '',
      fingerprint: '',
      detail: [],
      error: firstLine(result.stderr) || result.message || 'signature verification failed',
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
  return typeof path === 'string'
    && path.length > 0
    && path.length <= 4096
    && !path.includes('\0')
    && !path.startsWith('/')
    && !/^[A-Za-z]:[\\/]/.test(path)
    && path.split(/[\\/]/).every((part) => part !== '' && part !== '.' && part !== '..')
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
  const entry = status.files.find((file) => file.path === path || file.origPath === path)
  if (entry === undefined) {
    throw new GitQueryError('file-not-changed', 'That file is no longer in the working tree changes.')
  }

  const stages = []
  const addStage = (stage, text) => {
    if (text.trim() === '') return
    stages.push({ stage, ...makeDiff(text) })
  }

  if (entry.untracked) {
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null'
    const res = await runGit(root, [
      'diff', '--no-color', '--no-ext-diff', '--no-index', '--', nullDevice, entry.path,
    ], { acceptExitCodes: [1] })
    if (!res.ok) throw queryError(res)
    addStage('untracked', res.stdout)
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
