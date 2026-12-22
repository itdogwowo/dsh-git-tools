import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import {
  buildSnapshot,
  describeRemoteUrl,
  normalizeSignatureStatus,
  parseGitBoolean,
  parseGraphLog,
  parseLog,
  parseNameStatusZ,
  parseNumstatZ,
  parsePorcelainV2,
  parseRemoteList,
  parseScopedConfig,
  readCommit,
  readCommitDiff,
  readRefs,
  readWorktreeDiff,
} from '../lib/git.js'

process.env.GIT_CONFIG_GLOBAL = '/dev/null'
process.env.GIT_CONFIG_SYSTEM = '/dev/null'

const execFileP = promisify(execFile)

async function git(cwd, args, env = {}) {
  const { stdout } = await execFileP('git', ['-C', cwd, ...args], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      ...env,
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

async function commitAll(dir, message) {
  await git(dir, ['add', '-A'])
  await git(dir, ['commit', '-q', '-m', message])
}

async function makeFixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'dsh-git-tools-test-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const root = join(parent, 'demo-repo')
  await initRepo(root)

  await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
  await writeFile(join(root, 'b.txt'), 'bee\n')
  await writeFile(join(root, 'old name.txt'), 'old\n')
  await commitAll(root, 'Initial fixture')

  await writeFile(join(root, 'a.txt'), 'one\ntwo\nthree\n')
  await writeFile(join(root, 'old name.txt'), 'old\nnew line\n')
  await commitAll(root, 'Second commit')

  await writeFile(join(root, 'b.txt'), 'bee2\n')
  await writeFile(join(root, 'staged.txt'), 'staged line\n')
  await git(root, ['add', 'staged.txt'])
  await writeFile(join(root, 'scratch.md'), 'untracked\n')
  await git(root, ['remote', 'add', 'origin', 'https://user:topsecret@example.com/org/repo.git'])
  return { parent, root }
}

test('parsePorcelainV2 reads branch headers and every record kind', () => {
  const input = [
    '# branch.oid 1111111111111111111111111111111111111111',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 aaa bbb b.txt',
    '2 RM N... 100644 100644 100644 aaa bbb R100 renamed.txt',
    'a.txt',
    'u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict.txt',
    '? untracked.md',
    '1 .M N... 100644 100644 100644 aaa bbb file with spaces.txt',
  ].join('\0') + '\0'

  const parsed = parsePorcelainV2(input)
  assert.deepEqual(parsed.branch, {
    oid: '1111111111111111111111111111111111111111',
    head: 'main',
    upstream: 'origin/main',
    ahead: 2,
    behind: 1,
  })
  assert.equal(parsed.files.length, 5)
  assert.deepEqual(
    parsed.files.map((file) => [file.path, file.x, file.y, file.origPath, file.untracked, file.conflict]),
    [
      ['b.txt', 'M', '.', null, false, false],
      ['renamed.txt', 'R', 'M', 'a.txt', false, false],
      ['conflict.txt', 'U', 'U', null, false, true],
      ['untracked.md', '?', '?', null, true, false],
      ['file with spaces.txt', '.', 'M', null, false, false],
    ],
  )
})

test('parsePorcelainV2 recognizes unborn and detached branches', () => {
  const unborn = parsePorcelainV2('# branch.oid (initial)\0# branch.head main\0')
  assert.equal(unborn.branch.oid, null)
  assert.equal(unborn.branch.head, 'main')
  const detached = parsePorcelainV2('# branch.oid abcdef\0# branch.head (detached)\0')
  assert.equal(detached.branch.head, null)
  assert.equal(detached.branch.oid, 'abcdef')
})

test('parseNumstatZ handles text, binary, and rename records', () => {
  const text = ['2\t1\ta.txt', '-\t-\timage.png', '0\t0\t', 'old.txt', 'new name.txt'].join('\0') + '\0'
  assert.deepEqual(parseNumstatZ(text), [
    { path: 'a.txt', origPath: null, additions: 2, deletions: 1, binary: false },
    { path: 'image.png', origPath: null, additions: null, deletions: null, binary: true },
    { path: 'new name.txt', origPath: 'old.txt', additions: 0, deletions: 0, binary: false },
  ])
})

test('parseNameStatusZ handles status codes and rename paths', () => {
  const parsed = parseNameStatusZ('M\0a.txt\0R100\0old.txt\0new.txt\0D\0dead.txt\0')
  assert.deepEqual(parsed, [
    { status: 'M', score: '', path: 'a.txt', origPath: null },
    { status: 'R', score: '100', path: 'new.txt', origPath: 'old.txt' },
    { status: 'D', score: '', path: 'dead.txt', origPath: null },
  ])
})

test('parseLog reads fields, decorations, and signature letters', () => {
  const record = (sha, subject, sig, signer, refs, parents = '') => [sha, sha.slice(0, 7), 'Ada', 'ada@example.com', '1700000000', subject, sig, signer, refs, parents].join('\x00')
  const text = record('a'.repeat(40), 'First', 'G', 'ada@example.com', 'HEAD -> main, tag: v1', 'b'.repeat(40)) + '\n'
    + record('b'.repeat(40), 'Second', 'N', '', '', '') + '\n'
  const parsed = parseLog(text)
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].hash, 'a'.repeat(40))
  assert.equal(parsed[0].shortHash, 'aaaaaaa')
  assert.equal(parsed[0].authoredAt, 1700000000)
  assert.equal(parsed[0].signature, 'G')
  assert.equal(parsed[0].signer, 'ada@example.com')
  assert.deepEqual(parsed[0].refs, ['HEAD -> main', 'tag: v1'])
  assert.deepEqual(parsed[0].parents, ['b'.repeat(40)])
  assert.equal(parsed[1].signature, 'N')
  assert.deepEqual(parsed[1].refs, [])
  assert.deepEqual(parsed[1].parents, [])
})

test('describeRemoteUrl keeps only protocol and host, stripping userinfo', () => {
  assert.deepEqual(describeRemoteUrl('https://user:topsecret@github.com/org/repo.git'), { protocol: 'https', host: 'github.com' })
  assert.deepEqual(describeRemoteUrl('git@github.com:org/repo.git'), { protocol: 'ssh', host: 'github.com' })
  assert.deepEqual(describeRemoteUrl('ssh://git@host.example:2222/x.git'), { protocol: 'ssh', host: 'host.example' })
  assert.deepEqual(describeRemoteUrl('file:///tmp/repo'), { protocol: 'file', host: '' })
  assert.deepEqual(describeRemoteUrl('/tmp/repo'), { protocol: 'local', host: '' })
  assert.deepEqual(describeRemoteUrl('C:\\repo'), { protocol: 'local', host: '' })
  assert.equal(JSON.stringify(describeRemoteUrl('https://u:p@example.com/a/b')).includes('u:p'), false)
})

test('parseRemoteList deduplicates fetch/push pairs and keeps fetch URLs', () => {
  const text = 'origin\thttps://u:p@example.com/a.git (fetch)\norigin\thttps://u:p@example.com/a.git (push)\n'
    + 'upstream\tgit@gitlab.example:team/repo.git (push)\nupstream\tgit@gitlab.example:team/repo.git (fetch)\n'
  assert.deepEqual(parseRemoteList(text), [
    { name: 'origin', protocol: 'https', host: 'example.com' },
    { name: 'upstream', protocol: 'ssh', host: 'gitlab.example' },
  ])
})

test('small config and signature helpers', () => {
  assert.deepEqual(parseScopedConfig('global\tosxkeychain\nunknown\tcache --timeout=300\n'), [
    { scope: 'global', value: 'osxkeychain' },
    { scope: 'unknown', value: 'cache --timeout=300' },
  ])
  assert.equal(parseGitBoolean('yes'), true)
  assert.equal(parseGitBoolean('0'), false)
  assert.equal(parseGitBoolean('maybe'), null)
  assert.equal(parseGitBoolean(null), null)
  assert.equal(normalizeSignatureStatus('G'), 'G')
  assert.equal(normalizeSignatureStatus(''), 'N')
  assert.equal(normalizeSignatureStatus('weird'), 'N')
})

test('buildSnapshot reports history, working-tree changes, and safe auth facts', async (t) => {
  const { root } = await makeFixture(t)
  const snapshot = await buildSnapshot(root)

  assert.equal(snapshot.state, 'ok')
  assert.equal(snapshot.repo.name, basename(root))
  assert.equal(snapshot.head.branch, 'main')
  assert.equal(snapshot.head.unborn, false)
  assert.equal(snapshot.head.oid, snapshot.commits[0].hash)
  assert.deepEqual(snapshot.commits.map((commit) => commit.subject), ['Second commit', 'Initial fixture'])
  assert.equal(snapshot.commitTotal, 2)
  assert.equal(snapshot.upstream, null)

  assert.deepEqual(snapshot.changes.counts, { staged: 1, modified: 1, untracked: 1, conflicts: 0 })
  assert.equal(snapshot.changes.total, 3)
  assert.equal(snapshot.changes.truncated, false)
  const staged = snapshot.changes.files.find((file) => file.path === 'staged.txt')
  assert.equal(staged.staged, true)
  assert.equal(staged.unstaged, false)
  assert.equal(staged.additions, 1)
  const modified = snapshot.changes.files.find((file) => file.path === 'b.txt')
  assert.equal(modified.unstaged, true)
  assert.equal(modified.additions, 1)
  assert.equal(modified.deletions, 1)
  const untracked = snapshot.changes.files.find((file) => file.path === 'scratch.md')
  assert.equal(untracked.untracked, true)
  assert.equal(untracked.additions, null)

  assert.equal(snapshot.auth.remotes[0].name, 'origin')
  assert.deepEqual(snapshot.auth.remotes[0], { name: 'origin', protocol: 'https', host: 'example.com' })
  assert.equal(snapshot.auth.signing.format, 'openpgp')
  assert.equal(snapshot.auth.signing.commitGpgSign, null)

  const json = JSON.stringify(snapshot)
  assert.equal(json.includes('topsecret'), false)
  assert.equal(json.includes('user@'), false)
})

test('buildSnapshot returns normal not-git and error states', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'dsh-git-tools-test-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const plain = join(parent, 'plain')
  await mkdir(plain)

  const notGit = await buildSnapshot(plain)
  assert.equal(notGit.state, 'not-git')
  assert.equal(notGit.cwd, plain)

  const missing = await buildSnapshot(join(parent, 'does-not-exist'))
  assert.equal(missing.state, 'error')
  assert.equal(missing.error.code, 'cwd-unavailable')
})

test('buildSnapshot handles an unborn branch and a staged first file', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-unborn-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await initRepo(root)
  await writeFile(join(root, 'first.txt'), 'hello\n')
  await git(root, ['add', 'first.txt'])
  const snapshot = await buildSnapshot(root)

  assert.equal(snapshot.state, 'ok')
  assert.equal(snapshot.head.unborn, true)
  assert.equal(snapshot.head.oid, null)
  assert.equal(snapshot.head.branch, 'main')
  assert.deepEqual(snapshot.commits, [])
  assert.equal(snapshot.changes.counts.staged, 1)
  assert.equal(snapshot.changes.files[0].additions, 1)
})

test('snapshot commitLimit and fileLimit cap their lists and flag truncation', async (t) => {
  const { root } = await makeFixture(t)
  const snapshot = await buildSnapshot(root, { commitLimit: 1, fileLimit: 1 })
  assert.equal(snapshot.commits.length, 1)
  assert.equal(snapshot.commitTotal, 2)
  assert.equal(snapshot.changes.files.length, 1)
  assert.equal(snapshot.changes.total, 3)
  assert.equal(snapshot.changes.truncated, true)
  assert.deepEqual(snapshot.limits, { commitLimit: 1, fileLimit: 1, refLimit: 500 })
})

test('snapshot reads signing/helper configuration without exposing key values', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-auth-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await initRepo(root)
  await writeFile(join(root, 'a.txt'), 'a\n')
  await commitAll(root, 'Initial')
  await git(root, ['config', 'commit.gpgsign', 'true'])
  await git(root, ['config', 'gpg.format', 'ssh'])
  await git(root, ['config', 'user.signingkey', '/definitely/not/a/real/signing-key'])
  await git(root, ['config', 'gpg.ssh.allowedSignersFile', '/definitely/not/a/real/allowed-signers'])
  await git(root, ['config', 'credential.helper', 'store --file=/definitely/not/a/real/credential-store'])
  await git(root, ['config', '--add', 'credential.helper', '!f() { echo token=ghp_SECRETVALUE; }; f'])

  const snapshot = await buildSnapshot(root)
  assert.equal(snapshot.auth.signing.commitGpgSign, true)
  assert.equal(snapshot.auth.signing.format, 'ssh')
  assert.equal(snapshot.auth.signing.signingKeyConfigured, true)
  assert.equal(snapshot.auth.signing.allowedSignersConfigured, true)
  assert.deepEqual(snapshot.auth.credentialHelpers.map((entry) => entry.value), ['store', '(inline shell helper)'])
  const json = JSON.stringify(snapshot)
  assert.equal(json.includes('/definitely/not/a/real'), false)
  assert.equal(json.includes('credential-store'), false)
  assert.equal(json.includes('ghp_SECRETVALUE'), false)
  assert.equal(json.includes('--timeout'), false)
})

test('readCommit returns metadata, file stats, and a signature object', async (t) => {
  const { root } = await makeFixture(t)
  const snapshot = await buildSnapshot(root)
  const fullHash = snapshot.commits[0].hash
  const detail = await readCommit(root, fullHash.slice(0, 7))

  assert.equal(detail.hash, fullHash)
  assert.equal(detail.subject, 'Second commit')
  assert.equal(detail.shortHash, fullHash.slice(0, 7))
  assert.equal(detail.authorName, 'Test Author')
  assert.equal(detail.stats.files, 2)
  assert.equal(detail.stats.additions, 2)
  assert.equal(detail.stats.deletions, 0)
  assert.deepEqual(detail.files.map((file) => file.path).sort(), ['a.txt', 'old name.txt'])
  assert.equal(detail.signature.status, 'N')
  assert.deepEqual(detail.signature.detail, [])
})

test('readWorktreeDiff returns staged, unstaged, and untracked patches', async (t) => {
  const { root } = await makeFixture(t)

  const unstaged = await readWorktreeDiff(root, 'b.txt')
  assert.equal(unstaged.stages.length, 1)
  assert.equal(unstaged.stages[0].stage, 'unstaged')
  assert.match(unstaged.stages[0].text, /\+bee2/)

  const staged = await readWorktreeDiff(root, 'staged.txt')
  assert.equal(staged.stages.length, 1)
  assert.equal(staged.stages[0].stage, 'staged')
  assert.match(staged.stages[0].text, /\+staged line/)

  const untracked = await readWorktreeDiff(root, 'scratch.md')
  assert.equal(untracked.untracked, true)
  assert.equal(untracked.stages[0].stage, 'untracked')
  assert.match(untracked.stages[0].text, /\+untracked/)

  await assert.rejects(() => readWorktreeDiff(root, 'nope.txt'), (error) => error.code === 'file-not-changed')
  await assert.rejects(() => readWorktreeDiff(root, '../outside'), (error) => error.code === 'bad-path')
})

test('readCommitDiff patches one file and validates paths', async (t) => {
  const { root } = await makeFixture(t)
  const snapshot = await buildSnapshot(root)
  const hash = snapshot.commits[0].hash
  const patch = await readCommitDiff(root, hash, 'a.txt')
  assert.match(patch.text, /\+three/)
  assert.equal(patch.truncated, false)
  assert.equal(patch.binary, false)
  await assert.rejects(() => readCommitDiff(root, hash, '/etc/passwd'), (error) => error.code === 'bad-path')
})

test('buildSnapshot is read-only: it does not refresh the index', async (t) => {
  const { root } = await makeFixture(t)
  const index = join(root, '.git', 'index')
  const before = (await stat(index)).mtimeMs
  await buildSnapshot(root)
  await readCommit(root, (await buildSnapshot(root)).commits[0].hash)
  assert.equal((await stat(index)).mtimeMs, before)
})

test('SSH-signed commits report a good signature and verification detail', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-signed-'))
  const keyDir = await mkdtemp(join(tmpdir(), 'dsh-git-tools-signer-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  t.after(() => rm(keyDir, { recursive: true, force: true }))
  await initRepo(root)

  const keyPath = join(keyDir, 'id_ed25519')
  try {
    await execFileP('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'signer@example.com', '-f', keyPath])
  } catch {
    t.skip('ssh-keygen is not available')
    return
  }
  const pub = (await import('node:fs/promises')).readFile
  const publicKey = await pub(keyPath + '.pub', 'utf8')
  const allowedSigners = join(keyDir, 'allowed_signers')
  await writeFile(allowedSigners, 'signer@example.com ' + publicKey.trim() + '\n')

  await git(root, ['config', 'user.email', 'signer@example.com'])
  await git(root, ['config', 'gpg.format', 'ssh'])
  await git(root, ['config', 'user.signingkey', keyPath])
  await git(root, ['config', 'gpg.ssh.allowedSignersFile', allowedSigners])
  await writeFile(join(root, 'signed.txt'), 'signed\n')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-S', '-m', 'Signed commit'])

  const snapshot = await buildSnapshot(root)
  assert.equal(snapshot.commits[0].subject, 'Signed commit')
  assert.equal(snapshot.commits[0].signature, 'G')
  assert.equal(snapshot.auth.signing.format, 'ssh')
  assert.equal(snapshot.auth.signing.signingKeyConfigured, true)
  assert.equal(snapshot.auth.signing.allowedSignersConfigured, true)

  const detail = await readCommit(root, snapshot.commits[0].hash)
  assert.equal(detail.signature.status, 'G')
  assert.match(detail.signature.signer, /signer@example\.com/)
  assert.ok(detail.signature.fingerprint.length > 0)
  assert.ok(detail.signature.detail.some((line) => /Good "git" signature/i.test(line)))
})

test('readCommit keeps a multi-line message body without repeating the subject', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-message-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await initRepo(root)
  await writeFile(join(root, 'note.txt'), 'x\n')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', 'Subject line', '-m', 'Body line one.\nBody line two.'])
  const snapshot = await buildSnapshot(root)
  const detail = await readCommit(root, snapshot.commits[0].hash)
  assert.equal(detail.subject, 'Subject line')
  assert.equal(detail.body.trim(), 'Body line one.\nBody line two.')
  assert.equal(detail.body.includes('Subject line'), false)
})

test('parseGraphLog keeps connector lines and commit graph prefixes intact', () => {
  const record = (sha, subject, refs, parents = '') => [
    sha, sha.slice(0, 7), 'Ada', 'ada@example.com', '1700000000', subject, 'N', '', refs, parents,
  ].join('\x00')
  const text = '* \x00' + record('a'.repeat(40), 'tip', 'HEAD -> main', 'b'.repeat(40)) + '\n'
    + '|\\\n'
    + '| * \x00' + record('b'.repeat(40), 'side', 'feature', 'c'.repeat(40)) + '\n'
  const rows = parseGraphLog(text)
  assert.deepEqual(rows.map((row) => row.type), ['commit', 'line', 'commit'])
  assert.equal(rows[0].prefix, '* ')
  assert.equal(rows[0].subject, 'tip')
  assert.deepEqual(rows[0].refs, ['HEAD -> main'])
  assert.equal(rows[1].prefix, '|\\')
  assert.equal(rows[2].prefix, '| * ')
  assert.equal(rows[2].subject, 'side')
  assert.equal(rows[2].hash, 'b'.repeat(40))
  assert.deepEqual(rows[0].parents, ['b'.repeat(40)])
})

test('buildSnapshot exposes all branches and tags plus a multi-lane graph', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-tools-graph-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await initRepo(root)
  await writeFile(join(root, 'base.txt'), 'base\n')
  await commitAll(root, 'Base commit')
  await git(root, ['tag', '-a', 'v1.0', '-m', 'Release one'])

  await git(root, ['checkout', '-q', '-b', 'feature'])
  await writeFile(join(root, 'feature.txt'), 'feature\n')
  await commitAll(root, 'Feature commit')

  await git(root, ['checkout', '-q', 'main'])
  await writeFile(join(root, 'main.txt'), 'main\n')
  await commitAll(root, 'Main commit')
  await git(root, ['tag', 'light'])

  const snapshot = await buildSnapshot(root)
  assert.equal(snapshot.state, 'ok')
  assert.equal(snapshot.commits.length, 3)
  assert.equal(snapshot.commitTotal, 3)
  assert.ok(snapshot.graphRows.some((row) => row.type === 'line'), 'expected connector rows for a diverged branch')
  assert.ok(snapshot.graphRows.some((row) => row.type === 'commit' && row.prefix.includes('*')))
  assert.ok(snapshot.graphRows.filter((row) => row.type === 'commit').some((row) => row.refs.some((ref) => ref.includes('feature'))))

  assert.deepEqual(snapshot.refs.branches.map((branch) => branch.name).sort(), ['feature', 'main'])
  const current = snapshot.refs.branches.filter((branch) => branch.current === true)
  assert.deepEqual(current.map((branch) => branch.name), ['main'])
  assert.deepEqual(snapshot.refs.tags.map((tag) => tag.name).sort(), ['light', 'v1.0'])
  const annotated = snapshot.refs.tags.find((tag) => tag.name === 'v1.0')
  assert.equal(annotated.hash, (await git(root, ['rev-parse', 'v1.0^{commit}'])).trim())
  assert.equal(snapshot.refs.total, 4)

  const limited = await readRefs(root, 1)
  assert.equal(limited.total, 4)
  assert.equal(limited.truncated, true)
  assert.equal(limited.branches.length + limited.remotes.length + limited.tags.length, 1)
})
