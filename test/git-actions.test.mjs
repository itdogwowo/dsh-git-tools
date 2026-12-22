import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  GitQueryError,
  buildSnapshot,
  commitChanges,
  createBranch,
  fetchAll,
  pullBranch,
  pushBranch,
  readCommit,
  readWorktreeDiff,
  redactRemoteUrls,
  stageAll,
  stagePaths,
  switchBranch,
  unstageAll,
  unstagePaths,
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

async function initRepo(dir, { identity = true } = {}) {
  await mkdir(dir, { recursive: true })
  await git(dir, ['init', '-q', '-b', 'main'])
  if (identity) {
    await git(dir, ['config', 'user.name', 'Test Author'])
    await git(dir, ['config', 'user.email', 'test@example.com'])
  }
}

async function commitAll(dir, message) {
  await git(dir, ['add', '-A'])
  await git(dir, ['commit', '-q', '-m', message])
  return (await git(dir, ['rev-parse', 'HEAD'])).trim()
}

async function makeRepo(t, options) {
  const parent = await mkdtemp(join(tmpdir(), 'dsh-git-tools-actions-'))
  t.after(() => rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const root = join(parent, 'repo')
  await initRepo(root, options)
  return { parent, root }
}

async function makeRemoteFixture(t) {
  const parent = await mkdtemp(join(tmpdir(), 'dsh-git-tools-sync-'))
  t.after(() => rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const bare = join(parent, 'origin.git')
  const local = join(parent, 'local')
  const other = join(parent, 'other')
  await git(parent, ['init', '--bare', '-q', '-b', 'main', bare])
  await initRepo(local)
  await writeFile(join(local, 'file.txt'), 'base\n')
  await commitAll(local, 'Base')
  await git(local, ['remote', 'add', 'origin', bare])
  await git(local, ['push', '-q', '-u', 'origin', 'main'])
  await git(parent, ['clone', '-q', bare, other])
  await git(other, ['config', 'user.name', 'Test Author'])
  await git(other, ['config', 'user.email', 'test@example.com'])
  return { parent, bare, local, other }
}

test('stage and unstage actions handle modified, deleted, untracked and bulk changes', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'a.txt'), 'one\n')
  await writeFile(join(root, 'b.txt'), 'bee\n')
  await commitAll(root, 'Base')

  await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
  await rm(join(root, 'b.txt'))
  await writeFile(join(root, 'c.txt'), 'new\n')

  let snapshot = await buildSnapshot(root)
  assert.deepEqual(snapshot.changes.files.map((file) => file.path).sort(), ['a.txt', 'b.txt', 'c.txt'])
  assert.equal(snapshot.changes.counts.staged, 0)

  const partial = await stagePaths(root, ['a.txt', 'c.txt'])
  assert.deepEqual([...partial.paths].sort(), ['a.txt', 'c.txt'])
  snapshot = await buildSnapshot(root)
  const aStaged = snapshot.changes.files.find((file) => file.path === 'a.txt')
  const cStaged = snapshot.changes.files.find((file) => file.path === 'c.txt')
  const bDeleted = snapshot.changes.files.find((file) => file.path === 'b.txt')
  assert.equal(aStaged.staged, true)
  assert.equal(aStaged.unstaged, false)
  assert.equal(cStaged.staged, true)
  assert.equal(cStaged.x, 'A')
  assert.equal(bDeleted.unstaged, true)
  assert.equal(bDeleted.y, 'D')

  await assert.rejects(() => stagePaths(root, ['a.txt']), (error) => error.code === 'nothing-to-stage')
  await assert.rejects(() => unstagePaths(root, ['b.txt']), (error) => error.code === 'not-staged')

  await unstagePaths(root, ['a.txt', 'c.txt'])
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.files.find((file) => file.path === 'a.txt').unstaged, true)
  assert.equal(snapshot.changes.files.find((file) => file.path === 'c.txt').untracked, true)
  await assert.rejects(() => unstagePaths(root, ['a.txt']), (error) => error.code === 'not-staged')

  assert.deepEqual(await stageAll(root), { all: true })
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.counts.staged, 3)
  assert.equal(snapshot.changes.counts.modified, 0)
  assert.equal(snapshot.changes.counts.untracked, 0)
  assert.equal(snapshot.changes.files.every((file) => file.y === '.'), true)

  assert.deepEqual(await unstageAll(root), { all: true })
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.files.some((file) => file.staged), false)
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'one\ntwo\n')
  assert.equal(await readFile(join(root, 'c.txt'), 'utf8'), 'new\n')
  await assert.rejects(() => readFile(join(root, 'b.txt'), 'utf8'), /ENOENT/)

  await stagePaths(root, ['b.txt'])
  snapshot = await buildSnapshot(root)
  const deletion = snapshot.changes.files.find((file) => file.path === 'b.txt')
  assert.equal(deletion.staged, true)
  assert.equal(deletion.x, 'D')

  await assert.rejects(() => stagePaths(root, ['../outside']), (error) => error.code === 'bad-path')
  await assert.rejects(() => stagePaths(root, ['missing.txt']), (error) => error.code === 'file-not-changed')
  await assert.rejects(() => stagePaths(root, []), (error) => error.code === 'bad-input')
  await assert.rejects(() => unstagePaths(root, ['missing.txt']), (error) => error.code === 'file-not-changed')
})

test('stagePaths handles a staged rename with an unstaged follow-up edit', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'old name.txt'), 'a long baseline line\n'.repeat(12))
  await commitAll(root, 'Base')

  await git(root, ['mv', 'old name.txt', 'new name.txt'])
  await writeFile(join(root, 'new name.txt'), 'a long baseline line\n'.repeat(12) + 'extra\n')

  const snapshot = await buildSnapshot(root)
  const renamed = snapshot.changes.files.find((file) => file.path === 'new name.txt')
  assert.ok(renamed)
  assert.equal(renamed.origPath, 'old name.txt')
  assert.equal(renamed.staged, true)
  assert.equal(renamed.unstaged, true)

  const result = await stagePaths(root, ['new name.txt'])
  assert.deepEqual([...result.paths].sort(), ['new name.txt', 'old name.txt'])
  const after = await buildSnapshot(root)
  const staged = after.changes.files.find((file) => file.path === 'new name.txt')
  assert.equal(staged.staged, true)
  assert.equal(staged.unstaged, false)
  assert.equal(after.changes.files.some((file) => file.path === 'old name.txt'), false)

  await unstagePaths(root, ['new name.txt'])
  const unstaged = await buildSnapshot(root)
  assert.equal(unstaged.changes.files.find((file) => file.path === 'new name.txt').untracked, true)
  assert.equal(unstaged.changes.files.find((file) => file.path === 'old name.txt').y, 'D')
})

test('commitChanges creates commits, preserves message bodies, amends, and reports identity problems', async (t) => {
  const { root, parent } = await makeRepo(t)
  await writeFile(join(root, 'a.txt'), 'one\n')
  await commitAll(root, 'Base')

  await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
  await stagePaths(root, ['a.txt'])
  const created = await commitChanges(root, { message: '  Add feature  \n\nBody line one.\nBody line two.  ' })
  assert.match(created.hash, /^[0-9a-f]{40,64}$/)
  assert.equal(created.subject, 'Add feature')
  assert.equal(created.amended, false)
  assert.equal(created.shortHash.length >= 7, true)
  const detail = await readCommit(root, created.hash)
  assert.equal(detail.subject, 'Add feature')
  assert.equal(detail.body.trim(), 'Body line one.\nBody line two.')
  assert.equal((await git(root, ['rev-list', '--count', 'HEAD'])).trim(), '2')

  await assert.rejects(() => commitChanges(root, { message: 'Nothing staged' }), (error) => error.code === 'nothing-to-commit')

  await writeFile(join(root, 'b.txt'), 'b\n')
  await stagePaths(root, ['b.txt'])
  const amended = await commitChanges(root, { message: 'Add feature, amended\n\nFresh body', amend: true })
  assert.equal(amended.amended, true)
  assert.notEqual(amended.hash, created.hash)
  assert.equal((await git(root, ['rev-list', '--count', 'HEAD'])).trim(), '2')
  assert.equal((await git(root, ['rev-parse', 'HEAD'])).trim(), amended.hash)
  const amendedDetail = await readCommit(root, amended.hash)
  assert.equal(amendedDetail.body.trim(), 'Fresh body')
  assert.equal(amendedDetail.files.some((file) => file.path === 'b.txt'), true)

  await assert.rejects(() => commitChanges(root, { message: '   ' }), (error) => error.code === 'bad-input')
  await assert.rejects(() => commitChanges(root, { message: 'bad\u0000message' }), (error) => error.code === 'bad-input')
  await assert.rejects(() => commitChanges(root, { message: 'x'.repeat(10_001) }), (error) => error.code === 'bad-input')
  await assert.rejects(() => commitChanges(root, { message: 'ok', amend: 'yes' }), (error) => error.code === 'bad-input')
  await assert.rejects(() => commitChanges(root, {}), (error) => error.code === 'bad-input')

  const noIdentity = join(parent, 'no-identity')
  await initRepo(noIdentity, { identity: false })
  await git(noIdentity, ['config', 'user.useConfigOnly', 'true'])
  await writeFile(join(noIdentity, 'first.txt'), 'hello\n')
  await git(noIdentity, ['add', 'first.txt'])
  const emptyConfig = join(parent, 'empty.gitconfig')
  await writeFile(emptyConfig, '')
  const saved = {
    global: process.env.GIT_CONFIG_GLOBAL,
    system: process.env.GIT_CONFIG_SYSTEM,
    nosystem: process.env.GIT_CONFIG_NOSYSTEM,
  }
  process.env.GIT_CONFIG_GLOBAL = emptyConfig
  process.env.GIT_CONFIG_SYSTEM = emptyConfig
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  try {
    await assert.rejects(
      () => commitChanges(noIdentity, { message: 'Should fail' }),
      (error) => error instanceof GitQueryError && error.code === 'identity-missing',
    )
  } finally {
    if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL
    else process.env.GIT_CONFIG_GLOBAL = saved.global
    if (saved.system === undefined) delete process.env.GIT_CONFIG_SYSTEM
    else process.env.GIT_CONFIG_SYSTEM = saved.system
    if (saved.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM
    else process.env.GIT_CONFIG_NOSYSTEM = saved.nosystem
  }
})

test('unborn repositories can stage, unstage, and create their first commit', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'first.txt'), 'hello\n')
  assert.deepEqual(await stagePaths(root, ['first.txt']), { paths: ['first.txt'] })
  let snapshot = await buildSnapshot(root)
  assert.equal(snapshot.head.unborn, true)
  assert.equal(snapshot.changes.files[0].staged, true)

  await unstagePaths(root, ['first.txt'])
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.files[0].untracked, true)
  assert.equal(snapshot.changes.files[0].staged, false)

  await stageAll(root)
  await unstageAll(root)
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.files[0].untracked, true)

  await assert.rejects(
    () => commitChanges(root, { message: 'No HEAD to amend', amend: true }),
    (error) => error.code === 'nothing-to-commit',
  )
  await stageAll(root)
  const first = await commitChanges(root, { message: 'First commit' })
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.head.unborn, false)
  assert.equal(snapshot.head.oid, first.hash)
  assert.equal(snapshot.commitTotal, 1)

  await unstageAll(root)
  assert.deepEqual(await buildSnapshot(root).then((value) => value.changes.files), [])
})

test('branch operations validate names, switch safely, and create from a commit', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'state.txt'), 'base\n')
  const base = await commitAll(root, 'Base')
  await writeFile(join(root, 'state.txt'), 'main\n')
  await commitAll(root, 'Main change')
  const mainHead = (await git(root, ['rev-parse', 'HEAD'])).trim()

  const feature = await createBranch(root, 'feature')
  assert.deepEqual(feature, { branch: 'feature', startPoint: null })
  assert.equal((await buildSnapshot(root)).head.branch, 'feature')
  await writeFile(join(root, 'state.txt'), 'feature\n')
  await commitAll(root, 'Feature change')

  assert.deepEqual(await switchBranch(root, 'main'), { branch: 'main', unchanged: false })
  assert.equal((await buildSnapshot(root)).head.branch, 'main')
  assert.equal((await git(root, ['rev-parse', 'HEAD'])).trim(), mainHead)
  assert.deepEqual(await switchBranch(root, 'main'), { branch: 'main', unchanged: true })

  const fromBase = await createBranch(root, 'from-base', base)
  assert.equal(fromBase.branch, 'from-base')
  assert.equal(fromBase.startPoint, base)
  assert.equal((await git(root, ['rev-parse', 'HEAD'])).trim(), base)

  await assert.rejects(() => createBranch(root, 'from-base'), (error) => error.code === 'branch-exists')
  await assert.rejects(() => createBranch(root, 'bad..name'), (error) => error.code === 'invalid-branch')
  await assert.rejects(() => createBranch(root, '-bad'), (error) => error.code === 'invalid-branch')
  await assert.rejects(() => createBranch(root, 'bad name'), (error) => error.code === 'invalid-branch')
  await assert.rejects(() => createBranch(root, '(detached)'), (error) => error.code === 'invalid-branch')
  await assert.rejects(() => switchBranch(root, 'missing'), (error) => error.code === 'branch-not-found')
  await assert.rejects(() => createBranch(root, 'from-missing', 'zzzz'), (error) => error.code === 'bad-input')

  await switchBranch(root, 'main')
  await writeFile(join(root, 'state.txt'), 'uncommitted local edit\n')
  await assert.rejects(() => switchBranch(root, 'feature'), (error) => error.code === 'checkout-needs-confirm')
  await assert.rejects(
    () => switchBranch(root, 'feature', { confirmDirty: true }),
    (error) => error.code === 'dirty-worktree',
  )
  assert.equal((await buildSnapshot(root)).head.branch, 'main')
  assert.equal(await readFile(join(root, 'state.txt'), 'utf8'), 'uncommitted local edit\n')

  await git(root, ['restore', 'state.txt'])
  assert.deepEqual(await switchBranch(root, 'feature'), { branch: 'feature', unchanged: false })
  assert.equal(await readFile(join(root, 'state.txt'), 'utf8'), 'feature\n')
})

test('commitChanges refuses to commit while merge conflicts are unresolved', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'conflict.txt'), 'base\n')
  await commitAll(root, 'Base')
  await git(root, ['checkout', '-q', '-b', 'side'])
  await writeFile(join(root, 'conflict.txt'), 'side\n')
  await commitAll(root, 'Side')
  await git(root, ['checkout', '-q', 'main'])
  await writeFile(join(root, 'conflict.txt'), 'main\n')
  await commitAll(root, 'Main')
  await assert.rejects(() => git(root, ['merge', 'side']))

  const snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.counts.conflicts > 0, true)
  await assert.rejects(() => stageAll(root), (error) => error.code === 'unmerged-files')
  await assert.rejects(() => unstageAll(root), (error) => error.code === 'operation-in-progress')
  assert.match(await readFile(join(root, '.git', 'MERGE_HEAD'), 'utf8'), /^[0-9a-f]{40}/)
  assert.equal((await buildSnapshot(root)).changes.counts.conflicts > 0, true)
  await assert.rejects(
    () => commitChanges(root, { message: 'Should not commit' }),
    (error) => error.code === 'unmerged-files',
  )
})

test('fetch, fast-forward pull, and confirmed push operate on configured upstreams', async (t) => {
  const { bare, local, other } = await makeRemoteFixture(t)
  const base = (await git(bare, ['rev-parse', 'refs/heads/main'])).trim()

  assert.deepEqual(await fetchAll(local), { remote: 'all' })
  assert.deepEqual(await fetchAll(local, 'origin'), { remote: 'origin' })
  await assert.rejects(() => fetchAll(local, 'missing'), (error) => error.code === 'no-remote')

  await writeFile(join(local, 'file.txt'), 'from local\n')
  const localHead = await commitAll(local, 'Local change')
  assert.deepEqual(await pushBranch(local), { branch: 'main', remote: 'origin', upstream: 'origin/main' })
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), localHead)
  assert.notEqual(localHead, base)

  await fetchAll(other)
  let snapshot = await buildSnapshot(other)
  assert.equal(snapshot.upstream.behind, 1)
  assert.deepEqual(await pullBranch(other), { branch: 'main', remote: 'origin', upstream: 'origin/main' })
  assert.equal(await readFile(join(other, 'file.txt'), 'utf8'), 'from local\n')
  snapshot = await buildSnapshot(other)
  assert.equal(snapshot.head.oid, localHead)
  assert.equal(snapshot.upstream.behind, 0)

  await writeFile(join(other, 'file.txt'), 'from other\n')
  const otherHead = await commitAll(other, 'Other change')
  await pushBranch(other)
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), otherHead)
  await fetchAll(local)
  await pullBranch(local)
  assert.equal(await readFile(join(local, 'file.txt'), 'utf8'), 'from other\n')

  await writeFile(join(local, 'file.txt'), 'ahead locally\n')
  const aheadHead = await commitAll(local, 'Ahead')
  await pushBranch(local)
  await writeFile(join(other, 'file.txt'), 'diverged\n')
  const divergedHead = await commitAll(other, 'Diverged')
  await git(other, ['config', 'remote.origin.push', '+refs/heads/*:refs/heads/*'])
  await assert.rejects(() => pushBranch(other), (error) => error.code === 'push-rejected')
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), aheadHead)
  assert.equal((await git(other, ['rev-parse', 'HEAD'])).trim(), divergedHead)

  await fetchAll(other)
  await assert.rejects(() => pullBranch(other), (error) => error.code === 'not-fast-forward')
  assert.equal((await git(other, ['rev-parse', 'HEAD'])).trim(), divergedHead)

  await git(other, ['checkout', '-q', '-b', 'no-upstream'])
  await assert.rejects(() => pullBranch(other), (error) => error.code === 'no-upstream')
  await assert.rejects(() => pushBranch(other), (error) => error.code === 'no-upstream')
  await git(other, ['switch', '-q', 'main'])
  await git(other, ['checkout', '-q', '--detach', 'HEAD'])
  await assert.rejects(() => pullBranch(other), (error) => error.code === 'detached-head')
  await assert.rejects(() => pushBranch(other), (error) => error.code === 'detached-head')
})

test('a fast-forward pull that would overwrite local changes is refused', async (t) => {
  const { bare, local, other } = await makeRemoteFixture(t)
  await writeFile(join(other, 'file.txt'), 'remote update\n')
  await commitAll(other, 'Remote update')
  await pushBranch(other)
  await fetchAll(local)
  await writeFile(join(local, 'file.txt'), 'local uncommitted edit\n')

  await assert.rejects(() => pullBranch(local), (error) => error.code === 'dirty-worktree')
  assert.equal(await readFile(join(local, 'file.txt'), 'utf8'), 'local uncommitted edit\n')
  const localHead = (await git(local, ['rev-parse', 'HEAD'])).trim()
  const remoteHead = (await git(bare, ['rev-parse', 'refs/heads/main'])).trim()
  assert.notEqual(localHead, remoteHead)
})

test('fetch cannot be redirected to move or prune local branches by repo config', async (t) => {
  const { bare, local, other } = await makeRemoteFixture(t)
  const base = (await git(local, ['rev-parse', 'HEAD'])).trim()
  await git(local, ['branch', 'local-only'])
  await git(local, ['config', 'remote.origin.fetch', '+refs/heads/*:refs/heads/*'])

  await writeFile(join(other, 'file.txt'), 'remote moved\n')
  const remoteHead = await commitAll(other, 'Remote move')
  await pushBranch(other)
  await fetchAll(local, 'origin')

  assert.equal((await git(local, ['rev-parse', 'refs/heads/main'])).trim(), base)
  assert.equal((await git(local, ['branch', '--list', 'local-only'])).trim(), 'local-only')
  assert.equal((await git(local, ['rev-parse', 'refs/remotes/origin/main'])).trim(), remoteHead)
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), remoteHead)
})

test('push ignores follow-tags and other ref-expanding repository configuration', async (t) => {
  const { bare, local } = await makeRemoteFixture(t)
  await git(local, ['tag', 'extra-tag'])
  await git(local, ['config', 'push.followTags', 'true'])
  await git(local, ['config', 'push.recurseSubmodules', 'on-demand'])
  await writeFile(join(local, 'file.txt'), 'tagged change\n')
  const head = await commitAll(local, 'Tagged change')

  await pushBranch(local)
  assert.equal((await git(bare, ['rev-parse', 'refs/heads/main'])).trim(), head)
  assert.equal((await git(bare, ['tag', '--list', 'extra-tag'])).trim(), '')
})

test('a recreated old path does not alias a staged rename', async (t) => {
  const { root } = await makeRepo(t)
  await writeFile(join(root, 'old.txt'), 'well-known content\n'.repeat(12))
  await commitAll(root, 'Base')
  await git(root, ['mv', 'old.txt', 'new.txt'])
  await writeFile(join(root, 'new.txt'), 'well-known content\n'.repeat(12) + 'edit in new\n')
  await writeFile(join(root, 'old.txt'), 'recreated old path\n')

  const before = await buildSnapshot(root)
  assert.equal(before.changes.files.find((file) => file.path === 'old.txt').untracked, true)
  const diff = await readWorktreeDiff(root, 'old.txt')
  assert.equal(diff.untracked, true)
  assert.match(diff.stages[0].text, /\+recreated old path/)

  const staged = await stagePaths(root, ['old.txt'])
  assert.deepEqual(staged.paths, ['old.txt'])
  const after = await buildSnapshot(root)
  const newFile = after.changes.files.find((file) => file.path === 'new.txt')
  assert.equal(newFile.staged, true)
  assert.equal(newFile.unstaged, true)
  assert.equal(after.changes.files.find((file) => file.path === 'old.txt').staged, true)
})

test('commit fields are NUL-delimited so crafted messages cannot spoof signature state', async (t) => {
  const { root } = await makeRepo(t)
  const maliciousSubject = 'Innocent change\x1fG\x1fMallory <mallory@evil.example>\x1e'
  await writeFile(join(root, 'x.txt'), 'x\n')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', maliciousSubject + '\n\nBody'])

  const snapshot = await buildSnapshot(root)
  const tip = snapshot.commits[0]
  assert.equal(tip.subject, maliciousSubject)
  assert.equal(tip.signature, 'N')
  assert.equal(tip.signer, '')
  const detail = await readCommit(root, tip.hash)
  assert.equal(detail.subject, maliciousSubject)
  assert.equal(detail.signature.status, 'N')
  assert.equal(detail.signature.signer, '')

  await writeFile(join(root, 'y.txt'), 'y\n')
  await stagePaths(root, ['y.txt'])
  await assert.rejects(() => commitChanges(root, { message: 'Bad\x1fcontrol' }), (error) => error.code === 'bad-input')
  await assert.rejects(() => commitChanges(root, { message: 'Bad\x1econtrol' }), (error) => error.code === 'bad-input')
})

test('untracked nested repositories reported with a trailing slash can be viewed and staged', async (t) => {
  const { root } = await makeRepo(t)
  const nested = join(root, 'nested')
  await initRepo(nested)
  await writeFile(join(nested, 'inside.txt'), 'inside\n')
  await commitAll(nested, 'Nested repository')

  let snapshot = await buildSnapshot(root)
  const entry = snapshot.changes.files.find((file) => file.path === 'nested/')
  assert.ok(entry)
  assert.equal(entry.untracked, true)
  const diff = await readWorktreeDiff(root, 'nested/')
  assert.equal(diff.untracked, true)
  assert.deepEqual(diff.stages, [])

  assert.deepEqual(await stagePaths(root, ['nested/']), { paths: ['nested/'] })
  snapshot = await buildSnapshot(root)
  assert.equal(snapshot.changes.files.find((file) => file.path === 'nested').staged, true)
})

test('network and redaction failures do not expose remote URLs or local paths', async (t) => {
  const { root, parent } = await makeRepo(t)
  await writeFile(join(root, 'file.txt'), 'x\n')
  await commitAll(root, 'Base')
  const noRemote = join(parent, 'plain')
  await initRepo(noRemote)
  await writeFile(join(noRemote, 'file.txt'), 'x\n')
  await commitAll(noRemote, 'Base')
  await assert.rejects(() => fetchAll(noRemote), (error) => error.code === 'no-remote')

  const secretName = 'secret-remote-name.git'
  await git(root, ['remote', 'add', 'origin', `file:///${join(parent, secretName).replace(/\\/g, '/')}`])
  let failure
  try {
    await fetchAll(root)
  } catch (error) {
    failure = error
  }
  assert.ok(failure)
  assert.equal(failure.code === 'git-failed' || failure.code === 'no-remote', true)
  assert.equal(failure.message.includes('secret-remote-name'), false)
  assert.equal(failure.message.includes('file://'), false)
  assert.equal(failure.message.includes(parent), false)

  const raw = 'fatal: unable to access https://user:topsecret@example.com/org/repo.git '
    + 'and C:\\Users\\someone\\secret\\repo and git@example.com:team/repo.git '
    + "and 'C:\\Users\\someone\\my secret repo.git' "
    + "and 'C:\\Users\\O'\\''Brien\\secret\\repo'"
  const redacted = redactRemoteUrls(raw)
  assert.equal(redacted.includes('topsecret'), false)
  assert.equal(redacted.includes('example.com'), false)
  assert.equal(redacted.includes('someone'), false)
  assert.equal(redacted.includes('my secret repo'), false)
  assert.equal(redacted.includes('Brien'), false)
  assert.match(redacted, /<redacted-remote>/)
  assert.match(redacted, /<redacted-path>/)
})
