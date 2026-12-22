import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

function fakeReact() {
  return {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useEffect() {},
    useMemo(fn) {
      return fn()
    },
    useRef(value) {
      return { current: value }
    },
    useState(value) {
      return [typeof value === 'function' ? value() : value, () => {}]
    },
  }
}

function loadBundle(react) {
  let definition
  const previousWindow = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load(value) {
        definition = value
      },
    },
  }
  try {
    new Function(source)()
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
  assert.equal(definition.id, 'dsh-git-tools')
  const required = []
  const plugin = definition.factory((name) => {
    required.push(name)
    if (name === 'react') return react
    throw new Error('client must not require ' + name)
  })
  return { definition, plugin, required }
}

function interpolate(template, params) {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

test('client bundle exposes the expected plugin shape and only requires react', () => {
  const { definition, plugin, required } = loadBundle(fakeReact())
  assert.equal(definition.id, 'dsh-git-tools')
  assert.deepEqual(required, ['react'])
  assert.equal(plugin.name, 'dsh-git-tools')
  assert.deepEqual(plugin.inject, ['slots', 'locale'])
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(source.includes('@deepseek-ai/'), false)
})

test('every locale dictionary has the same keys and the same placeholders', () => {
  const { plugin } = loadBundle(fakeReact())
  const dicts = plugin.__dicts
  const expectedLocales = ['en', 'zh', 'zh-CN', 'zh-Hans', 'zh-TW', 'zh-HK', 'zh-Hant']
  assert.deepEqual(Object.keys(dicts).sort(), [...expectedLocales].sort())
  const baseKeys = Object.keys(dicts.en).sort()
  const placeholdersOf = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',')
  for (const [locale, dict] of Object.entries(dicts)) {
    assert.deepEqual(Object.keys(dict).sort(), baseKeys, locale + ' key set')
    for (const key of baseKeys) {
      assert.equal(typeof dict[key], 'string', locale + ' ' + key)
      assert.ok(dict[key].length > 0, locale + ' ' + key + ' is empty')
      assert.equal(placeholdersOf(dict[key]), placeholdersOf(dicts.en[key]), locale + ' ' + key + ' placeholders')
    }
  }
  for (const key of ['nav.label', 'tab.history', 'tab.changes', 'tab.auth', 'sig.G', 'sig.N', 'changes.empty', 'auth.credentials']) {
    assert.ok(key in dicts.en, key)
  }
})

test('apply registers the sidebar entry and matching main panel, and all locale dictionaries', () => {
  const { plugin } = loadBundle(fakeReact())
  const calls = { locales: [], injections: [], registrations: [] }
  let active = 'en'
  const ctx = {
    locale: {
      register(ns, localeId, dict) {
        calls.locales.push({ ns, localeId, dict })
        return () => {}
      },
      bind(ns) {
        return (key, params) => interpolate(plugin.__dicts[active][key] ?? key, params)
      },
    },
    slots: {
      inject(slotName, callback) {
        calls.injections.push(slotName)
        return callback()
      },
      register(options, component) {
        calls.registrations.push({ options, component })
        return () => {}
      },
    },
    effect(fn) {
      return fn()
    },
  }

  plugin.apply(ctx)

  assert.deepEqual(calls.injections, ['main', 'sidebar.panellist', 'conversation.view'])
  assert.deepEqual(calls.locales.map((entry) => entry.localeId).sort(), ['en', 'zh', 'zh-CN', 'zh-Hans', 'zh-TW', 'zh-HK', 'zh-Hant'].sort())
  assert.ok(calls.locales.every((entry) => entry.ns === 'dsh-git-tools'))

  const main = calls.registrations.find((entry) => entry.options.name === 'main')
  const sidebar = calls.registrations.find((entry) => entry.options.name === 'sidebar.panellist')
  const view = calls.registrations.find((entry) => entry.options.name === 'conversation.view')
  assert.ok(main)
  assert.ok(sidebar)
  assert.ok(view)
  assert.equal(main.options.key, 'git-workbench')
  assert.equal(main.options.locale, 'dsh-git-tools')
  assert.equal(sidebar.options.id, 'git-workbench')
  assert.equal(typeof sidebar.options.order, 'number')
  assert.equal(typeof sidebar.options.label, 'function')
  assert.equal(sidebar.options.label(), 'Git workbench')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(view.options.id, 'git-workbench')
  assert.equal(view.options.order, 20)
  assert.equal(view.options.locale, 'dsh-git-tools')
  assert.equal(view.options.label(), 'Git workbench')
  assert.equal(typeof view.component, 'function')

  const icon = sidebar.component({ size: 16, active: true })
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props.width, 16)
  assert.equal(icon.props['aria-hidden'], 'true')

  active = 'zh-TW'
  assert.equal(sidebar.options.label(), 'Git 工作台')
  assert.equal(ctx.locale.bind('dsh-git-tools')('tab.history'), '歷史')
})

test('the main panel follows the Session retained by the main view', () => {
  const { plugin } = loadBundle(fakeReact())
  const { mainSessionIdOf } = plugin.__test
  const state = {
    ids: ['a', 'b', 'c'],
    byId: {
      a: { id: 'a', retainedBy: { mainView: 0, other: 3 } },
      b: { id: 'b', retainedBy: { mainView: 1 } },
      c: { id: 'c', retainedBy: {} },
    },
  }
  assert.equal(mainSessionIdOf(state), 'b')
  assert.equal(mainSessionIdOf({ ids: [], byId: {} }), undefined)
  assert.equal(mainSessionIdOf(undefined), undefined)
  assert.equal(mainSessionIdOf({ ids: ['a'], byId: { a: { id: 'a' } } }), undefined)
})

test('workspace lookup resolves the project for a Session and clearly labels paths', () => {
  const { plugin } = loadBundle(fakeReact())
  const { workspaceOfSession, prettyPath } = plugin.__test
  const state = {
    items: [
      { workspaceId: 'w1', title: 'alpha', path: '/Users/someone/work/alpha', sessionIds: ['s1', 's2'] },
      { workspaceId: 'w2', title: 'beta', path: '/home/someone/beta', sessionIds: ['s3'] },
    ],
  }
  assert.equal(workspaceOfSession(state, 's2').title, 'alpha')
  assert.equal(workspaceOfSession(state, 's3').title, 'beta')
  assert.equal(workspaceOfSession(state, 'missing'), undefined)
  assert.equal(workspaceOfSession(null, 's1'), undefined)
  assert.equal(prettyPath('/Users/someone/work/alpha'), '~/work/alpha')
  assert.equal(prettyPath('/home/someone/beta'), '~/beta')
  assert.equal(prettyPath('C:\\Users\\someone\\repo'), '%USERPROFILE%\\repo')
  assert.equal(prettyPath(''), '')
})

test('client helpers classify diffs, signatures, and time', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = plugin.__test

  const diff = [
    'diff --git a/x b/x',
    'index 123..456 100644',
    '--- a/x',
    '+++ b/x',
    '@@ -1 +1 @@',
    '-old',
    '+new',
    ' context',
    '\\ No newline at end of file',
  ].join('\n')
  const lines = t.parseDiffLines(diff)
  assert.deepEqual(lines.map((line) => line.kind), ['meta', 'meta', 'file', 'file', 'hunk', 'del', 'add', 'ctx', 'meta'])
  assert.equal(lines[6].text, '+new')
  assert.equal(t.parseDiffLines('').length, 0)

  assert.equal(t.signatureTone('G'), 'ok')
  assert.equal(t.signatureTone('U'), 'warn')
  assert.equal(t.signatureTone('B'), 'bad')
  assert.equal(t.signatureTone('N'), 'muted')
  assert.equal(t.signatureTone(undefined), 'muted')

  const tr = (key, params) => key + (params === undefined ? '' : JSON.stringify(params))
  assert.equal(t.timeAgo(1000, 1000 + 30, tr), 'time.justNow')
  assert.equal(t.timeAgo(1000, 1000 + 90, tr), 'time.minutesAgo{"n":1}')
  assert.equal(t.timeAgo(1000, 1000 + 7200, tr), 'time.hoursAgo{"n":2}')
  assert.equal(t.timeAgo(1000, 1000 + 86400 * 2, tr), 'time.daysAgo{"n":2}')

  assert.equal(t.fileStateOf({ untracked: true, conflict: false }).letter, 'U')
  assert.equal(t.fileStateOf({ untracked: false, conflict: true }).letter, '!')
  assert.deepEqual(t.fileStateOf({ untracked: false, conflict: false, staged: true, x: 'A', y: '.' }).key, 'added')
  assert.deepEqual(t.commitStateOf({ status: 'D' }).key, 'deleted')

  assert.equal(t.errorText(tr, 'git-not-found'), 'error.git-not-found')
  assert.equal(t.errorText(tr, 'made-up-code'), 'error.unknown')
})

test('client styles use only DSH theme tokens plus the frame clearance variable', () => {
  const allowed = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
    '--dsw-alias-bg-overlay', '--dsw-alias-bg-mask-1', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill', '--dsh-frame-top-clearance', '--dsh-composer-height',
    '--gst-text-add', '--gst-text-del', '--gst-text-warn',
    '--gst-surface-subtle', '--gst-surface-hover', '--gst-surface-selected', '--gst-border-strong',
  ])
  const used = new Set([...source.matchAll(/var\((--[A-Za-z0-9-]+)/g)].map((match) => match[1]))
  for (const name of used) assert.ok(allowed.has(name), 'unexpected CSS variable: ' + name)
  assert.equal(/\b(?:document\.body|innerHTML|dangerouslySetInnerHTML)\b/.test(source), false)
  assert.equal(/\b#[0-9a-fA-F]{3,8}\b/.test(source), false)
  assert.match(source, /\.gst-page button:focus-visible/)
})

function flattenTree(node, output = []) {
  if (node === null || node === undefined || typeof node !== 'object') return output
  if (Array.isArray(node)) {
    for (const child of node) flattenTree(child, output)
    return output
  }
  output.push(node)
  for (const child of node.children ?? []) flattenTree(child, output)
  return output
}

test('HistoryPanel builds graph rows and the branches & tags panel without crashing', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = (key, params) => interpolate(plugin.__dicts.en[key] ?? key, params)
  const hash = 'a'.repeat(40)
  const commit = {
    hash, shortHash: 'aaaaaaa', authorName: 'Ada', authoredAt: 1700000000,
    subject: 'Initial', signature: 'N', signer: '', refs: ['HEAD -> main'],
  }
  const snapshot = {
    state: 'ok', sessionId: 's1', cwd: '/Users/someone/work/demo', commitTotal: 1,
    commits: [commit],
    graphRows: [
      { type: 'commit', prefix: '* ', ...commit },
      { type: 'line', prefix: '|\\' },
    ],
    refs: {
      branches: [{ name: 'main', hash, current: true }],
      remotes: [],
      tags: [{ name: 'v1.0', hash, subject: 'one' }],
      total: 2,
      truncated: false,
    },
  }
  const tree = plugin.__test.HistoryPanel({ t, sessionId: 's1', snapshot })
  const nodes = flattenTree(tree)
  assert.ok(nodes.some((node) => node.type === plugin.__test.RefsPanel))
  assert.ok(nodes.some((node) => node.type === plugin.__test.GraphPrefix && node.props.text === '* '))

  const graphNodes = flattenTree(plugin.__test.GraphPrefix({ text: '* ', tone: 'ok' }))
  assert.ok(graphNodes.some((node) => typeof node.props?.className === 'string'
    && node.props.className.includes('gst-graphStar')))

  const refsNodes = flattenTree(plugin.__test.RefsPanel({
    t, refs: snapshot.refs, selectedHash: hash, onPick() {},
  }))
  const refsText = refsNodes.flatMap((node) => node.children ?? [])
    .filter((child) => typeof child === 'string').join('\n')
  assert.match(refsText, /main/)
  assert.match(refsText, /v1\.0/)
  assert.match(refsText, /Branches & tags/)
})

function nodeText(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  return (node.children ?? []).map(nodeText).join('')
}

function makeT(plugin, locale = 'en') {
  return (key, params) => interpolate(plugin.__dicts[locale][key] ?? key, params)
}

test('change grouping, stageability, commit labels, and messages handle partial staging and amendments', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const helper = plugin.__test
  const files = [
    { path: 'staged-only.txt', staged: true, unstaged: false, untracked: false, conflict: false },
    { path: 'both.txt', staged: true, unstaged: true, untracked: false, conflict: false },
    { path: 'working.txt', staged: false, unstaged: true, untracked: false, conflict: false },
    { path: 'new.txt', staged: false, unstaged: false, untracked: true, conflict: false },
    { path: 'conflict.txt', staged: false, unstaged: false, untracked: false, conflict: true },
  ]
  const grouped = helper.groupChanges(files)
  assert.deepEqual(grouped.staged.map((file) => file.path), ['staged-only.txt', 'both.txt'])
  assert.deepEqual(grouped.working.map((file) => file.path), ['both.txt', 'working.txt', 'new.txt', 'conflict.txt'])
  assert.equal(helper.isStageableFile(files[0]), false)
  assert.equal(helper.isStageableFile(files[1]), true)
  assert.equal(helper.isStageableFile(files[3]), true)
  assert.equal(helper.isStageableFile(files[4]), true)

  assert.equal(helper.buildCommitMessage('  Fix graph alignment  ', '  Why it moved.\nSecond line.  '), 'Fix graph alignment\n\nWhy it moved.\nSecond line.')
  assert.equal(helper.buildCommitMessage('', 'body only'), '')
  assert.equal(helper.commitButtonKey(0, false, true), 'commit.buttonZero')
  assert.equal(helper.commitButtonKey(1, false, true), 'commit.buttonOne')
  assert.equal(helper.commitButtonKey(3, false, true), 'commit.button')
  assert.equal(helper.commitButtonKey(0, true, true), 'commit.amendButton')
  assert.equal(helper.branchNameOf(t, { branch: 'main', detached: false }), 'main')
  assert.equal(helper.branchNameOf(t, { branch: null, detached: true }), t('branch.detached'))
  assert.equal(helper.branchNameOf(t, { branch: null, detached: false, unborn: true }), t('branch.unborn'))
})

test('ChangesPanel renders the commit composer, grouped files, and per-file stage controls', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const hash = 'a'.repeat(40)
  const snapshot = {
    state: 'ok',
    sessionId: 's1',
    fetchedAt: 100,
    head: { branch: 'main', detached: false, unborn: false, oid: hash },
    changes: {
      counts: { staged: 1, modified: 1, untracked: 1, conflicts: 0 },
      total: 3,
      truncated: false,
      files: [
        { path: 'staged.txt', origPath: null, x: 'A', y: '.', staged: true, unstaged: false, untracked: false, conflict: false, additions: 2, deletions: 0, binary: false },
        { path: 'working.txt', origPath: null, x: '.', y: 'M', staged: false, unstaged: true, untracked: false, conflict: false, additions: 1, deletions: 1, binary: false },
        { path: 'new.txt', origPath: null, x: '?', y: '?', staged: false, unstaged: false, untracked: true, conflict: false, additions: null, deletions: null, binary: false },
      ],
    },
    commits: [],
    graphRows: [],
    refs: null,
    auth: null,
  }
  const tree = plugin.__test.ChangesPanel({
    t, sessionId: 's1', snapshot, onChanged() {}, notify() {},
  })
  const nodes = flattenTree(tree)
  assert.ok(nodes.some((node) => node.type === 'form' && String(node.props.className).includes('gst-composer')))
  assert.equal(nodes.filter((node) => node.type === 'section'
    && String(node.props?.className).split(' ').includes('gst-changeGroup')).length, 2)
  const submit = nodes.find((node) => node.type === 'button' && node.props.type === 'submit')
  assert.ok(submit)
  assert.equal(submit.props.disabled, true)
  assert.equal(nodeText(submit), t('commit.buttonOne'))
  const stageButtons = nodes.filter((node) => node.props?.['aria-label'] === t('changes.stageFile', { path: 'working.txt' }))
  assert.equal(stageButtons.length, 1)
  const unstageButtons = nodes.filter((node) => node.props?.['aria-label'] === t('changes.unstageFile', { path: 'staged.txt' }))
  assert.equal(unstageButtons.length, 1)
  const bulk = nodes.filter((node) => node.type === 'button').map(nodeText)
  assert.ok(bulk.includes(t('changes.stageAll')))
  assert.ok(bulk.includes(t('changes.unstageAll')))
  assert.ok(nodes.some((node) => node.type === 'input' && node.props.name === 'commit-summary'))
  assert.ok(nodes.some((node) => node.type === 'textarea' && node.props.name === 'commit-description'))
  assert.ok(nodes.some((node) => node.type === 'input' && node.props.type === 'checkbox'))
})

test('ChangesPanel pauses bulk actions and commit while conflicts remain, and labels per-file resolution', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const hash = 'a'.repeat(40)
  const snapshot = {
    state: 'ok',
    sessionId: 's1',
    fetchedAt: 100,
    head: { branch: 'main', detached: false, unborn: false, oid: hash },
    changes: {
      counts: { staged: 1, modified: 1, untracked: 0, conflicts: 1 },
      total: 2,
      truncated: false,
      files: [
        { path: 'staged.txt', origPath: null, x: 'A', y: '.', staged: true, unstaged: false, untracked: false, conflict: false, additions: 1, deletions: 0, binary: false },
        { path: 'conflict.txt', origPath: null, x: 'U', y: 'U', staged: false, unstaged: false, untracked: false, conflict: true, additions: null, deletions: null, binary: false },
      ],
    },
    commits: [],
    graphRows: [],
    refs: null,
    auth: null,
  }
  const tree = plugin.__test.ChangesPanel({
    t, sessionId: 's1', snapshot, onChanged() {}, notify() {},
  })
  const nodes = flattenTree(tree)
  const fullText = nodeText(tree)
  assert.ok(fullText.includes(t('commit.conflictsHint')))
  assert.ok(fullText.includes(t('changes.conflictBulkHint')))
  assert.ok(fullText.includes(t('changes.resolve')))
  assert.equal(nodes.filter((node) => node.props?.['aria-label'] === t('changes.stageFile', { path: 'conflict.txt' })).length, 0)
  const resolve = nodes.find((node) => node.props?.['aria-label'] === t('changes.resolveFile', { path: 'conflict.txt' }))
  assert.ok(resolve)
  assert.equal(resolve.props.disabled, false)
  const buttons = nodes.filter((node) => node.type === 'button')
  const stageAll = buttons.find((node) => nodeText(node) === t('changes.stageAll'))
  const unstageAll = buttons.find((node) => nodeText(node) === t('changes.unstageAll'))
  const submit = buttons.find((node) => node.props.type === 'submit')
  assert.equal(stageAll.props.disabled, true)
  assert.equal(unstageAll.props.disabled, true)
  assert.equal(submit.props.disabled, true)
  assert.equal(stageAll.props.title, t('changes.conflictBulkHint'))
})

test('RefsPanel offers branch switching and an inline new-branch form with validation errors', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const hash = 'b'.repeat(40)
  const refs = {
    branches: [
      { name: 'main', hash, current: true },
      { name: 'feature/demo', hash, current: false },
    ],
    remotes: [],
    tags: [],
    total: 2,
    truncated: false,
  }
  const baseProps = {
    t,
    refs,
    selectedHash: hash,
    onPick() {},
    onNewBranch() {},
    onSwitchBranch() {},
    branchBusy: null,
    branchError: null,
    dirty: true,
  }
  const idleNodes = flattenTree(plugin.__test.RefsPanel({ ...baseProps, branchForm: null }))
  assert.equal(idleNodes.filter((node) => node.props?.['aria-label'] === t('refs.switchTo', { branch: 'feature/demo' })).length, 1)
  assert.ok(idleNodes.some((node) => node.type === 'button' && nodeText(node).includes(t('refs.newBranch'))))
  const formNodes = flattenTree(plugin.__test.RefsPanel({
    ...baseProps,
    branchForm: { name: 'bad branch', startPoint: hash },
    branchError: { code: 'invalid-branch', message: 'fatal: bad name' },
  }))
  const input = formNodes.find((node) => node.type === 'input')
  assert.equal(input.props.value, 'bad branch')
  const errorNode = formNodes.find((node) => node.type === plugin.__test.ActionError)
  assert.ok(errorNode)
  const errorTextContent = nodeText(flattenTree(errorNode.type(errorNode.props)))
  assert.match(errorTextContent, /valid branch name/)
  assert.match(errorTextContent, /fatal: bad name/)
})

test('SyncActions shows ahead/behind counts, honours disabled sync states, and opens a push confirmation', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const head = { branch: 'main', detached: false, unborn: false, oid: 'c'.repeat(40) }
  const data = {
    state: 'ok',
    sessionId: 's1',
    head,
    upstream: { name: 'origin/main', ahead: 2, behind: 1 },
    auth: { remotes: [{ name: 'origin', protocol: 'https', host: 'example.com' }] },
  }
  const nodes = flattenTree(plugin.__test.SyncActions({
    t, sessionId: 's1', data, onChanged() {}, onFeedback() {},
  }))
  const buttons = nodes.filter((node) => node.type === 'button')
  const push = buttons.find((node) => String(node.props['aria-label']).startsWith(t('sync.push')))
  const pull = buttons.find((node) => String(node.props['aria-label']).startsWith(t('sync.pull')))
  assert.ok(push && pull)
  assert.equal(push.props.disabled, false)
  assert.match(nodeText(push), /↑2/)
  assert.match(nodeText(pull), /↓1/)

  const disabled = flattenTree(plugin.__test.SyncActions({
    t,
    sessionId: 's1',
    data: { ...data, upstream: null, auth: { remotes: [] } },
    onChanged() {},
    onFeedback() {},
  })).filter((node) => node.type === 'button')
  assert.ok(disabled.every((node) => node.props.disabled === true))
  assert.equal(disabled.find((node) => String(node.props['aria-label']).startsWith(t('sync.fetch'))).props.title, t('sync.noRemote'))

  const confirmation = flattenTree(plugin.__test.ConfirmDialog({
    t,
    title: t('sync.confirmPushTitle'),
    body: t('sync.confirmPushOne', { branch: 'main', upstream: 'origin/main' }),
    confirmLabel: t('sync.confirmPush'),
    busyLabel: t('sync.pushing'),
    busy: false,
    onConfirm() {},
    onCancel() {},
  }))
  assert.ok(confirmation.some((node) => node.props?.role === 'dialog' && node.props['aria-modal'] === 'true'))
  assert.match(nodeText(confirmation.find((node) => node.props?.role === 'dialog')), /never force-pushes/)
  assert.ok(confirmation.some((node) => node.type === 'button' && nodeText(node) === t('sync.confirmPush')))
})

test('new action errors are translated and the old Source tree branding is gone', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const codes = [
    'nothing-to-commit', 'identity-missing', 'branch-exists', 'branch-not-found',
    'invalid-branch', 'dirty-worktree', 'no-upstream', 'no-remote', 'detached-head',
    'not-fast-forward', 'push-rejected', 'confirmation-required', 'file-not-staged',
    'bad-upstream', 'not-staged', 'nothing-to-stage', 'unmerged-files',
    'operation-in-progress', 'plan-changed',
    'action-busy',
    'checkout-needs-confirm',
  ]
  for (const code of codes) {
    const text = plugin.__test.errorText(t, code)
    assert.notEqual(text, t('error.unknown'), code)
    assert.ok(text.length > 0)
  }
  assert.equal(source.includes('Source tree'), false)
  assert.equal(source.includes('SOURCE TREE'), false)
  assert.equal(source.includes('git-source-tree'), false)
})
