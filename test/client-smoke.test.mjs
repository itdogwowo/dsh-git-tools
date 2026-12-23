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
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'layout'])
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

test('apply registers the main panel and starts the settings entry inside More', () => {
  const { plugin } = loadBundle(fakeReact())
  const calls = { locales: [], injections: [], registrations: [], disposed: [] }
  const selectedPanels = []
  const events = []
  let active = 'en'
  const ctx = {
    layout: {
      selectPanel(panelId) {
        selectedPanels.push(panelId)
        events.push('panel:' + String(panelId))
      },
    },
    get(name) {
      return name === 'layout' ? ctx.layout : undefined
    },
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
        return () => { calls.disposed.push(options.name) }
      },
    },
    effect(fn) {
      return fn()
    },
  }

  plugin.apply(ctx)

  assert.deepEqual(calls.injections, ['main', 'conversation.view', 'sidebar.panellist.actions'])
  assert.deepEqual(calls.locales.map((entry) => entry.localeId).sort(), ['en', 'zh', 'zh-CN', 'zh-Hans', 'zh-TW', 'zh-HK', 'zh-Hant'].sort())
  assert.ok(calls.locales.every((entry) => entry.ns === 'dsh-git-tools'))

  const main = calls.registrations.find((entry) => entry.options.name === 'main')
  const view = calls.registrations.find((entry) => entry.options.name === 'conversation.view')
  const more = calls.registrations.find((entry) => entry.options.name === 'sidebar.panellist.actions')
  assert.ok(main)
  assert.ok(view)
  assert.ok(more)
  assert.equal(calls.registrations.some((entry) => entry.options.name === 'sidebar.panellist'), false)
  assert.equal(main.options.key, 'git-workbench-settings')
  assert.equal(main.options.locale, 'dsh-git-tools')
  assert.equal(more.options.id, 'git-workbench-settings:entry')
  assert.equal(more.options.order, -10)
  assert.equal(more.options.locale, 'dsh-git-tools')
  assert.equal(more.component, plugin.__test.SidebarMoreEntry)
  assert.equal(typeof main.options.inject, 'function')
  const injected = main.options.inject()
  assert.equal(typeof injected.onBackToChat, 'function')
  injected.onBackToChat()
  assert.deepEqual(selectedPanels, [null])
  assert.equal(typeof main.component, 'function')
  assert.notEqual(main.component, view.component)
  assert.equal(main.component, plugin.__test.MainGitSettingsPage)
  assert.equal(view.options.id, 'git-workbench')
  assert.equal(view.options.order, 20)
  assert.equal(view.options.locale, 'dsh-git-tools')
  assert.equal(view.options.label(), 'Git workbench')
  assert.equal(typeof view.component, 'function')

  // Default placement: a role="menuitem" row inside the sidebar More menu.
  events.length = 0
  const moreTree = more.component({
    t: ctx.locale.bind('dsh-git-tools'),
    onDismiss: () => events.push('dismiss'),
  })
  const moreNodes = flattenTree(moreTree)
  const moreStyle = moreNodes.find((node) => node.type === 'style')
  assert.ok(moreStyle)
  assert.match(moreStyle.children[0], /\.gst-moreRow \{/)
  assert.match(moreStyle.children[0], /--dsw-alias-label-primary/)
  assert.equal(moreStyle.children[0].includes('--gst-'), false)
  const moreButton = moreNodes.find((node) => node.type === 'button' && node.props.role === 'menuitem')
  assert.ok(moreButton)
  assert.match(nodeText(moreButton), /Git workbench settings/)
  moreButton.props.onClick()
  assert.deepEqual(events, ['dismiss', 'panel:git-workbench-settings'])
  assert.equal(plugin.__test.getSidebarPlacement(), 'more')

  // Moving to its own sidebar row disposes the More row and registers the icon entry.
  plugin.__test.setSidebarPlacement('sidebar')
  assert.equal(plugin.__test.getSidebarPlacement(), 'sidebar')
  assert.ok(calls.disposed.includes('sidebar.panellist.actions'))
  const sidebar = calls.registrations.filter((entry) => entry.options.name === 'sidebar.panellist').at(-1)
  assert.ok(sidebar)
  assert.equal(sidebar.options.id, 'git-workbench-settings')
  assert.equal(sidebar.options.order, 26)
  assert.equal(sidebar.options.locale, 'dsh-git-tools')
  assert.equal(typeof sidebar.options.label, 'function')
  assert.equal(sidebar.options.label(), 'Git workbench settings')
  assert.equal(sidebar.component, plugin.__test.SettingsGlyph)
  assert.notEqual(sidebar.component, plugin.__test.GitWorkbenchIcon)
  const icon = sidebar.component({ size: 16, active: true })
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props.width, 16)
  assert.equal(icon.props['aria-hidden'], 'true')

  active = 'zh-TW'
  assert.equal(sidebar.options.label(), 'Git 工作台設定')
  assert.equal(view.options.label(), 'Git 工作台')
  assert.equal(ctx.locale.bind('dsh-git-tools')('tab.history'), '歷史')

  // Moving back re-disposes the sidebar row and reuses the single main panel.
  plugin.__test.setSidebarPlacement('more')
  assert.equal(plugin.__test.getSidebarPlacement(), 'more')
  assert.ok(calls.disposed.includes('sidebar.panellist'))
  assert.equal(calls.registrations.filter((entry) => entry.options.name === 'main').length, 1)
  assert.equal(calls.registrations.filter((entry) => entry.options.name === 'sidebar.panellist.actions').length, 2)
})

test('apply starts in More and follows the persisted sidebar placement from the Host', async () => {
  const originalWindow = globalThis.window
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.window = {}
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, value: { sidebarPlacement: 'sidebar' } }),
    }
  }
  try {
    const { plugin } = loadBundle(fakeReact())
    const calls = { injections: [], registrations: [], disposed: [] }
    const ctx = {
      layout: { selectPanel() {} },
      get(name) {
        return name === 'layout' ? ctx.layout : undefined
      },
      locale: {
        register() { return () => {} },
        bind() { return (key, params) => interpolate(plugin.__dicts.en[key] ?? key, params) },
      },
      slots: {
        inject(slotName, callback) {
          calls.injections.push(slotName)
          return callback()
        },
        register(options, component) {
          calls.registrations.push({ options, component })
          return () => { calls.disposed.push(options.name) }
        },
      },
      effect(fn) {
        return fn()
      },
    }
    plugin.apply(ctx)
    assert.equal(plugin.__test.getSidebarPlacement(), 'more')
    assert.equal(calls.registrations.some((entry) => entry.options.name === 'sidebar.panellist'), false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(requests.map((entry) => entry.url), ['/api/dsh-git-tools/rpc'])
    assert.deepEqual(requests[0].body, { op: 'uiSettingsGet' })
    assert.equal(plugin.__test.getSidebarPlacement(), 'sidebar')
    assert.ok(calls.disposed.includes('sidebar.panellist.actions'))
    assert.equal(calls.registrations.filter((entry) => entry.options.name === 'sidebar.panellist').length, 1)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    globalThis.fetch = originalFetch
  }
})

test('the retained-Session selector picks the Session marked by the main view', () => {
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
    '--gst-attention', '--gst-attention-text', '--gst-attention-soft', '--gst-attention-border',
    '--gst-surface-subtle', '--gst-surface-hover', '--gst-surface-selected',
    '--gst-border-strong', '--gst-border-soft', '--gst-border-input', '--gst-accent', '--gst-accent-soft',
    '--gst-sidebar-bg', '--gst-graph-w', '--gst-lane-',
    '--gst-lane-0', '--gst-lane-1', '--gst-lane-2', '--gst-lane-3', '--gst-lane-4', '--gst-lane-5',
  ])
  const used = new Set([...source.matchAll(/var\((--[A-Za-z0-9-]+)/g)].map((match) => match[1]))
  for (const name of used) assert.ok(allowed.has(name), 'unexpected CSS variable: ' + name)
  assert.equal(/\b(?:document\.body|innerHTML|dangerouslySetInnerHTML)\b/.test(source), false)
  assert.equal(/\b#[0-9a-fA-F]{3,8}\b/.test(source), false)
  assert.match(source, /\.gst-page button:focus-visible/)
  assert.match(source, /@container gst-main \(max-width: 900px\)/)
  assert.match(source, /@container gst-page \(max-width: 900px\)/)
  assert.equal(/@media \(max-width:/.test(source), false)
  assert.match(source, /\.gst-syncGroup \{ display: inline-flex; align-items: center; gap: 6px; padding: 0; border: 0; background: transparent; \}/)
  assert.match(source, /\.gst-syncGroup \.gst-syncBtn \{[^}]*width: 92px;[^}]*height: 28px;[^}]*border: 1px solid var\(--gst-border-input\);/)
  assert.match(source, /\.gst-syncIcon \{[^}]*width: 16px;[^}]*height: 16px;/)
  assert.match(source, /\.gst-dockFields \.gst-input \{[^}]*height: 52px;[^}]*font-size: 12px;/)
  assert.match(source, /\.gst-dockFields \.gst-textarea \{[^}]*height: 52px;/)
  assert.match(source, /\.gst-composerSubmit\.gst-commitBtn \{[^}]*min-width: 148px;[^}]*height: 32px;/)
  assert.match(source, /@keyframes gst-pulse/)
  assert.match(source, /prefers-reduced-motion: reduce[^}]*gst-pendingDot\.is-pulsing/)
  assert.match(source, /\.gst-viewNavCount\.is-attention \{[^}]*color: var\(--gst-attention-text\)/)
  assert.match(source, /\.gst-settingsPage \{/)
  assert.match(source, /\.gst-settingsMasthead \{/)
  assert.match(source, /\.gst-credRow \{/)
  assert.match(source, /\.gst-settingsBody \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/)
  assert.match(source, /\.gst-settingsColumns \{ grid-template-columns: minmax\(0, 1fr\); \}/)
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

function makeHistoryCommits() {
  const a = 'a'.repeat(40)
  const b = 'b'.repeat(40)
  const c = 'c'.repeat(40)
  const d = 'd'.repeat(40)
  return [
    {
      hash: a, shortHash: 'aaaaaaa', authorName: 'Ada', authorEmail: 'ada@example.com',
      authoredAt: 1700000000, subject: 'Merge feature', signature: 'N', signer: '',
      refs: ['HEAD -> main', 'tag: v1.0'], parents: [b, c],
    },
    {
      hash: b, shortHash: 'bbbbbbb', authorName: 'Ada', authorEmail: 'ada@example.com',
      authoredAt: 1699999000, subject: 'Feature work', signature: 'G', signer: 'ada@example.com',
      refs: ['feature'], parents: [d],
    },
    {
      hash: c, shortHash: 'ccccccc', authorName: 'Bob', authorEmail: 'bob@example.com',
      authoredAt: 1699998000, subject: 'Main work', signature: 'N', signer: '',
      refs: [], parents: [d],
    },
    {
      hash: d, shortHash: 'ddddddd', authorName: 'Ada', authorEmail: 'ada@example.com',
      authoredAt: 1699997000, subject: 'Initial', signature: 'N', signer: '',
      refs: [], parents: [],
    },
  ]
}

test('buildGraphLayout keeps merge lanes stable and CommitGraph draws nodes and edges', () => {
  const { plugin } = loadBundle(fakeReact())
  const commits = makeHistoryCommits()
  const layout = plugin.__test.buildGraphLayout(commits)
  assert.equal(layout.rows.length, 4)
  assert.equal(layout.rows[0].lane, 0)
  assert.equal(layout.rows[0].isMerge, true)
  assert.equal(layout.rows[1].lane, 0)
  assert.equal(layout.rows[2].lane, 1)
  assert.equal(layout.rows[3].lane, 0)
  assert.equal(layout.laneCount, 2)
  assert.ok(layout.graphWidth >= 44)
  assert.ok(layout.rows[0].edges.length >= 2)
  const svgNodes = flattenTree(plugin.__test.CommitGraph({ row: layout.rows[0], selected: true }))
  assert.ok(svgNodes.some((node) => node.type === 'svg'))
  assert.ok(svgNodes.filter((node) => node.type === 'path').length >= 2)
  assert.equal(svgNodes.filter((node) => node.type === 'circle').length, 2)
  assert.deepEqual(
    plugin.__test.filterCommits(commits, 'FEATURE').map((commit) => commit.shortHash),
    ['aaaaaaa', 'bbbbbbb'],
  )
  assert.deepEqual(plugin.__test.filterCommits(commits, 'bob').map((commit) => commit.shortHash), ['ccccccc'])
  assert.deepEqual(plugin.__test.filterCommits(commits, ''), commits)
  assert.deepEqual(plugin.__test.filterCommits(commits, 'no-such-match'), [])
})

test('HistoryPanel renders the graph-first commit table and a commit inspector', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const commits = makeHistoryCommits()
  const snapshot = {
    state: 'ok', sessionId: 's1', cwd: '/Users/someone/work/demo', commitTotal: 4,
    commits,
    changes: { counts: { staged: 0, modified: 0, untracked: 0, conflicts: 0 }, total: 0 },
    auth: { remotes: [] },
    refs: {
      branches: [{ name: 'main', hash: commits[0].hash, current: true }],
      remotes: [], tags: [{ name: 'v1.0', hash: commits[0].hash }],
      total: 2, truncated: false,
    },
  }
  const tree = plugin.__test.HistoryPanel({
    t, sessionId: 's1', snapshot, selectedHash: commits[2].hash, onSelectHash() {},
    onBranchFromCommit() {}, branchBusy: null,
  })
  const nodes = flattenTree(tree)
  const rows = nodes.filter((node) => node.type === 'button' && String(node.props.className).split(' ').includes('gst-commitRow'))
  assert.equal(rows.length, 4)
  assert.equal(rows.filter((row) => row.props['aria-pressed'] === true).length, 1)
  assert.equal(rows.find((row) => row.props['aria-pressed'] === true).props.title.startsWith(commits[2].hash), true)
  assert.equal(nodes.filter((node) => node.type === plugin.__test.CommitGraph).length, 4)
  assert.ok(nodes.some((node) => node.type === 'aside' && node.props['aria-label'] === t('history.detail')))
  assert.ok(nodes.some((node) => node.type === 'code' && node.props.className === 'gst-colHash' && node.children.includes('aaaaaaa')))
  const refChips = flattenTree(plugin.__test.CommitRefChips({ t, refs: commits[0].refs }))
  const chipText = nodeText(refChips)
  assert.match(chipText, /main/)
  assert.match(chipText, /v1\.0/)
})

test('WorkspaceSidebar drives view navigation and renders the persistent refs tree', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const commits = makeHistoryCommits()
  const data = {
    state: 'ok', sessionId: 's1',
    commits, commitTotal: 4,
    changes: { total: 2, counts: { staged: 0, modified: 2, untracked: 0, conflicts: 0 } },
    refs: {
      branches: [{ name: 'main', hash: commits[0].hash, current: true }, { name: 'feature', hash: commits[1].hash, current: false }],
      remotes: [], tags: [{ name: 'v1.0', hash: commits[0].hash }], total: 3, truncated: false,
    },
  }
  const tree = plugin.__test.WorkspaceSidebar({
    t, data, view: 'changes', setView() {}, selectedHash: commits[0].hash,
    onPickCommit() {}, onNewBranch() {}, onSwitchBranch() {},
    branchBusy: null, branchForm: null, branchError: null, dirty: false,
    onBranchNameChange() {}, onSubmitBranch() {}, onCancelBranch() {}, onDismissBranchError() {},
  })
  const nodes = flattenTree(tree)
  const nav = nodes.filter((node) => node.type === 'button' && String(node.props.className).includes('gst-viewNavItem'))
  assert.equal(nav.length, 3)
  const activeNav = nav.find((node) => node.props['aria-current'] === 'page')
  assert.match(nodeText(activeNav), /Changes/)
  assert.ok(activeNav.props.className.split(' ').includes('has-attention'))
  assert.equal(activeNav.props['aria-label'], t('attention.navPending', { count: 2 }))
  const activeNavNodes = flattenTree(activeNav)
  const activeCount = activeNavNodes.find((node) => String(node.props?.className).includes('gst-viewNavCount'))
  assert.equal(nodeText(activeCount), '2')
  assert.ok(activeCount.props.className.includes('is-attention'))
  assert.equal(activeNavNodes.some((node) => String(node.props?.className).includes('gst-viewNavPulse')), false)
  const sidebarProps = {
    t, data, view: 'history', setView() {}, selectedHash: commits[0].hash,
    onPickCommit() {}, onNewBranch() {}, onSwitchBranch() {},
    branchBusy: null, branchForm: null, branchError: null, dirty: false,
    onBranchNameChange() {}, onSubmitBranch() {}, onCancelBranch() {}, onDismissBranchError() {},
  }
  const historyNav = flattenTree(plugin.__test.WorkspaceSidebar(sidebarProps))
    .filter((node) => node.type === 'button' && String(node.props.className).includes('gst-viewNavItem'))
  const changesNav = historyNav.find((node) => nodeText(node).includes('Changes'))
  const changesPulse = flattenTree(changesNav).find((node) => String(node.props?.className).includes('gst-viewNavPulse'))
  assert.ok(changesPulse)
  assert.ok(changesPulse.props.className.includes('is-pulsing'))
  const conflictData = {
    ...data,
    changes: { total: 3, counts: { staged: 0, modified: 2, untracked: 0, conflicts: 1 } },
  }
  const conflictNav = flattenTree(plugin.__test.WorkspaceSidebar({ ...sidebarProps, data: conflictData }))
    .filter((node) => node.type === 'button' && String(node.props.className).includes('gst-viewNavItem'))
    .find((node) => nodeText(node).includes('Changes'))
  assert.ok(conflictNav.props.className.includes('has-conflict'))
  assert.equal(conflictNav.props['aria-label'], t('attention.navConflict', { count: 3, conflicts: 1 }))
  assert.ok(flattenTree(conflictNav).some((node) => String(node.props?.className).includes('gst-viewNavCount')
    && node.props.className.includes('is-conflict')))
  const refsNode = nodes.find((node) => node.type === plugin.__test.RefsPanel)
  assert.ok(refsNode)
  const refsTree = plugin.__test.RefsPanel(refsNode.props)
  const refsText = nodeText(refsTree)
  assert.match(refsText, /feature/)
  assert.match(refsText, /v1\.0/)
})

test('PendingChangesBar points at uncommitted work and escalates conflicts', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  assert.equal(plugin.__test.PendingChangesBar({ t, count: 0, conflicts: 0, onReview() {} }), null)
  let reviewed = 0
  const normalTree = plugin.__test.PendingChangesBar({ t, count: 2, conflicts: 0, onReview: () => { reviewed += 1 } })
  const normal = flattenTree(normalTree)
  const bar = normal.find((node) => node.props?.className === 'gst-pendingBar')
  assert.ok(bar)
  assert.equal(bar.props.role, undefined)
  const statusText = normal.find((node) => node.props?.className === 'gst-pendingText')
  assert.ok(statusText)
  assert.equal(statusText.props.role, 'status')
  assert.ok(normal.some((node) => String(node.props?.className).includes('gst-pendingDot')
    && node.props.className.includes('is-pulsing')))
  assert.match(nodeText(bar), new RegExp(t('attention.banner', { count: 2 })))
  const review = normal.find((node) => node.type === 'button' && nodeText(node) === t('attention.review'))
  assert.ok(review)
  review.props.onClick()
  assert.equal(reviewed, 1)

  const urgentTree = plugin.__test.PendingChangesBar({ t, count: 3, conflicts: 1, onReview() {} })
  const urgent = flattenTree(urgentTree)
  assert.ok(urgent.some((node) => String(node.props?.className).includes('gst-pendingBar')
    && node.props.className.includes('is-conflict')))
  assert.match(nodeText(urgent.find((node) => String(node.props?.className).includes('gst-pendingBar'))),
    new RegExp(t('attention.bannerConflict', { count: 1 })))
})

test('app bar, auth view, and the initial page state render without crashing', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const commits = makeHistoryCommits()
  const data = {
    state: 'ok',
    sessionId: 's1',
    cwd: '/Users/someone/work/demo',
    repo: { name: 'demo', root: '/Users/someone/work/demo' },
    head: { branch: 'main', detached: false, unborn: false, oid: commits[0].hash },
    upstream: { name: 'origin/main', ahead: 1, behind: 2 },
    commits,
    commitTotal: 4,
    changes: { total: 2, counts: { staged: 1, modified: 1, untracked: 0, conflicts: 0 } },
    auth: {
      credentialHelpers: [{ scope: 'global', value: 'manager' }],
      remotes: [{ name: 'origin', protocol: 'https', host: 'example.com' }],
      signing: { commitGpgSign: false, format: 'openpgp', signingKeyConfigured: false, allowedSignersConfigured: false },
      unknown: { helpers: false, remotes: false, signing: false },
    },
    refs: { branches: [{ name: 'main', hash: commits[0].hash, current: true }], remotes: [], tags: [], total: 1, truncated: false },
  }
  const headerNodes = flattenTree(plugin.__test.PageHeader({
    t,
    sessionId: 's1',
    data,
    busy: false,
    canRefresh: true,
    onRefresh() {},
    onChanged() {},
    onFeedback() {},
    workspace: { title: 'Demo workspace', path: '/Users/someone/work/demo' },
    claimMutation() { return true },
    releaseMutation() {},
  }))
  assert.ok(headerNodes.some((node) => node.type === 'header' && node.props.className === 'gst-appbar'))
  const headerText = nodeText(headerNodes.find((node) => node.type === 'header'))
  assert.match(headerText, /Demo workspace/)
  assert.match(headerText, /demo/)
  assert.ok(headerNodes.some((node) => node.props?.className === 'gst-chip'))

  const authNodes = flattenTree(plugin.__test.AuthPanel({ t, snapshot: data }))
  assert.ok(authNodes.some((node) => node.type === 'section' && node.props.className.includes('gst-authView')))
  assert.ok(authNodes.some((node) => node.props?.className === 'gst-authGrid'))
  assert.match(nodeText(authNodes.find((node) => node.props?.className === 'gst-authGrid')), /manager/)

  const pageNodes = flattenTree(plugin.__test.GitWorkbenchPage({ t, sessionId: 's1' }))
  assert.ok(pageNodes.some((node) => node.props?.className === 'gst-stateArea'))
  assert.ok(pageNodes.some((node) => node.type === plugin.__test.PageHeader))
})

test('GitWorkbenchPage keeps all three work areas mounted and switches with hidden slots', () => {
  const base = fakeReact()
  let index = 0
  const commits = makeHistoryCommits()
  const data = {
    state: 'ok',
    sessionId: 's1',
    fetchedAt: 100,
    cwd: '/Users/someone/work/demo',
    repo: { name: 'demo', root: '/Users/someone/work/demo' },
    head: { branch: 'main', detached: false, unborn: false, oid: commits[0].hash },
    upstream: { name: 'origin/main', ahead: 1, behind: 0 },
    commits,
    commitTotal: 4,
    changes: {
      counts: { staged: 1, modified: 1, untracked: 0, conflicts: 0 },
      total: 2,
      truncated: false,
      files: [
        { path: 'a.txt', origPath: null, x: '.', y: 'M', staged: false, unstaged: true, untracked: false, conflict: false, additions: 1, deletions: 0, binary: false },
        { path: 'b.txt', origPath: null, x: 'A', y: '.', staged: true, unstaged: false, untracked: false, conflict: false, additions: 1, deletions: 0, binary: false },
      ],
    },
    auth: {
      credentialHelpers: [], remotes: [{ name: 'origin', protocol: 'https', host: 'example.com' }],
      signing: { commitGpgSign: false, format: 'openpgp', signingKeyConfigured: false, allowedSignersConfigured: false },
      unknown: { helpers: false, remotes: false, signing: false },
    },
    refs: { branches: [{ name: 'main', hash: commits[0].hash, current: true }], remotes: [], tags: [], total: 1, truncated: false },
  }
  const initial = [data, false, null, 0, 'changes', false, null, null, null, null, null, null]
  const react = {
    ...base,
    useState(initialValue) {
      const value = index < initial.length ? initial[index] : initialValue
      index += 1
      return [typeof value === 'function' ? value() : value, () => {}]
    },
  }
  const { plugin } = loadBundle(react)
  const t = makeT(plugin)
  const tree = plugin.__test.GitWorkbenchPage({ t, sessionId: 's1' })
  const nodes = flattenTree(tree)
  const workspace = nodes.find((node) => node.props?.className === 'gst-workspace')
  assert.ok(workspace)
  assert.ok(nodes.some((node) => node.type === plugin.__test.WorkspaceSidebar))
  assert.equal(nodes.filter((node) => node.props?.className === 'gst-viewSlot').length, 3)
  assert.equal(nodes.filter((node) => node.props?.className === 'gst-viewSlot' && node.props.hidden === false).length, 1)
  assert.equal(nodes.some((node) => node.type === plugin.__test.ChangesPanel), true)
  assert.equal(nodes.some((node) => node.type === plugin.__test.HistoryPanel), true)
  assert.equal(nodes.some((node) => node.type === plugin.__test.AuthPanel), true)
  assert.equal(nodes.some((node) => node.props?.className === 'gst-historyView'), false)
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

function loadHydrated(values) {
  const base = fakeReact()
  let index = 0
  const react = {
    ...base,
    useState(initial) {
      const value = index < values.length ? values[index] : initial
      index += 1
      return [typeof value === 'function' ? value() : value, () => {}]
    },
  }
  return loadBundle(react)
}

const SETTINGS_ITEM = { id: 'cred-aaaaaaaaaaaaaaaaaaaa', label: 'Work GitHub', realm: 'github.com', username: 'alice', hasSecret: true }

function settingsState(overrides = {}) {
  const state = {
    items: [SETTINGS_ITEM], supported: true, loading: false, loadError: null,
    realm: '', username: '', secret: '', secretVisible: false, editingId: null,
    saving: false, deletingId: null, formError: null, notice: null, removeItem: null,
    deleteError: null, section: 'credentials', pendingBack: false,
    placement: 'more', placementSaving: false,
    label: '', defaultCredentialId: null, defaultSaving: false,
    customRealmChosen: false,
    ...overrides,
  }
  return [
    state.items, state.supported, state.loading, state.loadError,
    state.realm, state.username, state.secret, state.secretVisible, state.editingId,
    state.saving, state.deletingId, state.formError, state.notice, state.removeItem, state.deleteError,
    state.section, state.pendingBack,
    state.placement, state.placementSaving,
    state.label, state.defaultCredentialId, state.defaultSaving,
    state.customRealmChosen,
  ]
}

test('GitSettingsPage is a standalone settings screen with its own styles and navigation', () => {
  const { plugin } = loadHydrated(settingsState())
  const t = makeT(plugin)
  const backs = []
  const tree = plugin.__test.GitSettingsPage({ t, onBackToChat: () => backs.push('chat') })
  const nodes = flattenTree(tree)
  const style = nodes.find((node) => node.type === 'style')
  assert.ok(style)
  assert.match(style.children[0], /\.gst-settingsPage/)
  assert.match(style.children[0], /\.gst-settingsMasthead/)
  assert.ok(nodes.some((node) => node.props?.className === 'gst-page gst-settingsPage'))
  assert.ok(nodes.some((node) => node.props?.className === 'gst-settingsBody'))
  assert.ok(nodes.some((node) => node.props?.className === 'gst-settingsMasthead'))
  assert.equal(nodes.some((node) => node.props?.className === 'gst-workspace'), false)
  assert.equal(nodes.some((node) => node.props?.className === 'gst-appbar'), false)
  const back = nodes.find((node) => node.type === 'button' && node.props.className === 'gst-settingsBack')
  assert.ok(back)
  assert.match(nodeText(back), new RegExp(t('settings.backToChat')))
  back.props.onClick()
  assert.deepEqual(backs, ['chat'])
  const text = nodeText(tree)
  assert.match(text, new RegExp(t('settings.appTitle')))
  assert.match(text, /github\.com/)
  assert.match(text, /alice/)
  assert.match(text, /Work GitHub/)
  assert.match(text, new RegExp(t('settings.footnote').slice(0, 20)))
  const tabs = nodes.filter((node) => node.type === 'button' && node.props.role === 'tab')
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props['aria-selected'], true)
  assert.equal(tabs[1].props['aria-selected'], false)
  assert.equal(tabs[0].props['aria-controls'], 'gst-settings-panel-credentials')
  assert.equal(tabs[1].props['aria-controls'], 'gst-settings-panel-security')
  assert.match(nodeText(tabs[0]), new RegExp(t('settings.credentialsTitle')))
  assert.match(nodeText(tabs[1]), new RegExp(t('settings.tabSecurity')))
  const credentialsPanel = nodes.find((node) => node.props?.id === 'gst-settings-panel-credentials')
  assert.ok(credentialsPanel)
  assert.equal(credentialsPanel.props.role, 'tabpanel')
  assert.equal(credentialsPanel.props.hidden, false)
  const securityNode = nodes.find((node) => node.type === plugin.__test.SecurityModelPanel)
  assert.ok(securityNode)
  assert.equal(securityNode.props.hidden, true)
  assert.ok(nodes.some((node) => node.props?.className === 'gst-settingsColumns'))
  const rows = nodes.filter((node) => node.props?.className === 'gst-credRow')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].props.role, 'listitem')
  assert.equal(nodes.some((node) => node.props?.className === 'gst-credList' && node.props.role === 'list'), true)
  const realm = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-realm')
  const secret = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-secret')
  assert.ok(realm)
  assert.equal(realm.props.value, '')
  assert.equal(realm.props.readOnly, false)
  assert.equal(secret.props.type, 'password')
  assert.equal(secret.props.value, '')
  assert.equal(secret.props.id, 'gst-settings-secret')
  assert.equal(secret.props['aria-describedby'], 'gst-settings-secret-hint')
  const secretLabel = nodes.find((node) => node.type === 'label' && node.props.htmlFor === 'gst-settings-secret')
  assert.ok(secretLabel)
  assert.match(nodeText(secretLabel), new RegExp(t('settings.secretLabel')))
  assert.equal(flattenTree(secretLabel).some((node) => node.type === 'input' || node.type === 'button'), false)
  const labelInput = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-label')
  assert.ok(labelInput)
  assert.equal(labelInput.props.value, '')
  assert.equal(labelInput.props.placeholder, t('settings.labelPlaceholder'))
  assert.ok(nodes.some((node) => node.type === 'button'
    && node.props['aria-label'] === t('settings.editAction', { realm: plugin.__test.credentialOptionLabel(SETTINGS_ITEM) })))
  assert.ok(nodes.some((node) => node.type === 'button'
    && node.props['aria-label'] === t('settings.removeAction', { realm: plugin.__test.credentialOptionLabel(SETTINGS_ITEM) })))
  const submit = nodes.find((node) => node.type === 'button' && node.props.type === 'submit')
  assert.match(nodeText(submit), new RegExp(t('settings.save')))
})

test('GitSettingsPage offers common HTTPS hosts and still allows a free-form realm', () => {
  const { plugin } = loadHydrated(settingsState())
  const t = makeT(plugin)
  const nodes = flattenTree(plugin.__test.GitSettingsPage({ t }))
  const preset = nodes.find((node) => node.type === 'select' && node.props.id === 'gst-settings-realm-preset')
  assert.ok(preset)
  const options = flattenTree(preset).filter((node) => node.type === 'option')
  assert.deepEqual(options.map((node) => node.props.value), ['', ...plugin.__test.COMMON_REALMS.map((entry) => entry.host), 'custom'])
  for (const label of ['GitHub — github.com', 'GitLab — gitlab.com', 'Bitbucket — bitbucket.org', 'Gitee — gitee.com', 'Codeberg — codeberg.org', 'Azure DevOps — dev.azure.com']) {
    assert.ok(options.some((node) => nodeText(node) === label), label)
  }
  assert.equal(preset.props.value, '')
  assert.equal(typeof preset.props.onChange, 'function')
  const hint = nodes.find((node) => node.props?.id === 'gst-settings-realm-preset-hint')
  assert.match(nodeText(hint), /non-default ports are allowed/)
  const realm = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-realm')
  assert.equal(realm.props.id, 'gst-settings-realm')
  assert.equal(realm.props.readOnly, false)

  assert.equal(plugin.__test.realmPresetOf(''), '')
  assert.equal(plugin.__test.realmPresetOf('github.com'), 'github.com')
  assert.equal(plugin.__test.realmPresetOf(' HTTPS://GitLab.com/ '), 'gitlab.com')
  assert.equal(plugin.__test.realmPresetOf('git.example.com:8443'), 'custom')

  const matched = loadHydrated(settingsState({ realm: 'gitee.com' }))
  const matchedSelect = flattenTree(matched.plugin.__test.GitSettingsPage({ t: makeT(matched.plugin) }))
    .find((node) => node.type === 'select' && node.props.id === 'gst-settings-realm-preset')
  assert.equal(matchedSelect.props.value, 'gitee.com')
  const custom = loadHydrated(settingsState({ realm: 'git.example.com:8443' }))
  const customSelect = flattenTree(custom.plugin.__test.GitSettingsPage({ t: makeT(custom.plugin) }))
    .find((node) => node.type === 'select' && node.props.id === 'gst-settings-realm-preset')
  assert.equal(customSelect.props.value, 'custom')
  const customMode = loadHydrated(settingsState({ customRealmChosen: true }))
  const customModeSelect = flattenTree(customMode.plugin.__test.GitSettingsPage({ t: makeT(customMode.plugin) }))
    .find((node) => node.type === 'select' && node.props.id === 'gst-settings-realm-preset')
  assert.equal(customModeSelect.props.value, 'custom')

  const editing = loadHydrated(settingsState({
    editingId: SETTINGS_ITEM.id, label: 'Work GitHub', realm: 'github.com', username: 'alice',
  }))
  const editingNodes = flattenTree(editing.plugin.__test.GitSettingsPage({ t: makeT(editing.plugin) }))
  assert.equal(editingNodes.some((node) => node.type === 'select' && node.props.id === 'gst-settings-realm-preset'), false)
  assert.equal(editingNodes.find((node) => node.type === 'input' && node.props.name === 'credential-realm').props.readOnly, true)
})

test('GitSettingsPage switches the form into edit mode without ever prefilling the secret', () => {
  const { plugin } = loadHydrated(settingsState({
    label: 'Work GitHub', realm: 'github.com', username: 'alice', editingId: SETTINGS_ITEM.id,
  }))
  const t = makeT(plugin)
  const tree = plugin.__test.GitSettingsPage({ t })
  const nodes = flattenTree(tree)
  const realm = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-realm')
  const label = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-label')
  const username = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-username')
  const secret = nodes.find((node) => node.type === 'input' && node.props.name === 'credential-secret')
  assert.equal(realm.props.value, 'github.com')
  assert.equal(label.props.value, 'Work GitHub')
  assert.equal(realm.props.readOnly, true)
  assert.equal(realm.props['aria-readonly'], 'true')
  assert.equal(username.props.value, 'alice')
  assert.equal(secret.props.value, '')
  assert.equal(secret.props.placeholder, t('settings.secretKeepPlaceholder'))
  const submit = nodes.find((node) => node.type === 'button' && node.props.type === 'submit')
  assert.match(nodeText(submit), new RegExp(t('settings.update')))
  assert.match(nodeText(tree), new RegExp(t('settings.formEditHint')))
  assert.ok(nodes.some((node) => node.type === 'button'
    && String(node.props.className).includes('gst-credCancel')))
})

test('GitSettingsPage renders loading, empty, unavailable, and remove-confirmation states', () => {
  const loading = loadHydrated(settingsState({ items: [], loading: true }))
  const loadingNodes = flattenTree(loading.plugin.__test.GitSettingsPage({ t: makeT(loading.plugin) }))
  assert.ok(loadingNodes.some((node) => node.props?.className === 'gst-settingsState'))
  assert.equal(loadingNodes.some((node) => node.props?.className === 'gst-credRow'), false)

  const empty = loadHydrated(settingsState({ items: [] }))
  const emptyTree = empty.plugin.__test.GitSettingsPage({ t: makeT(empty.plugin) })
  const emptyText = nodeText(emptyTree)
  assert.match(emptyText, new RegExp(makeT(empty.plugin)('settings.empty')))
  assert.match(emptyText, new RegExp(makeT(empty.plugin)('settings.emptyHint')))
  assert.ok(flattenTree(emptyTree).some((node) => node.props?.className === 'gst-credEmpty'))

  const unavailable = loadHydrated(settingsState({ items: [], supported: false }))
  const unavailableTree = unavailable.plugin.__test.GitSettingsPage({ t: makeT(unavailable.plugin) })
  const unavailableNodes = flattenTree(unavailableTree)
  assert.match(nodeText(unavailableTree), new RegExp(makeT(unavailable.plugin)('settings.unavailable')))
  assert.equal(unavailableNodes.some((node) => node.props?.name === 'credential-realm'), false)

  const failedDelete = loadHydrated(settingsState({ deleteError: { code: 'credentials-failed', message: '' } }))
  const failedDeleteT = makeT(failedDelete.plugin)
  const failedDeleteNodes = flattenTree(failedDelete.plugin.__test.GitSettingsPage({ t: failedDeleteT }))
  const deleteErrorNode = failedDeleteNodes.find((node) => node.type === failedDelete.plugin.__test.ActionError
    && node.props.message === failedDeleteT('settings.deleteFailed'))
  assert.ok(deleteErrorNode)
  const saveErrorNode = failedDeleteNodes.find((node) => node.type === failedDelete.plugin.__test.ActionError
    && node.props.message === failedDeleteT('settings.saveFailed'))
  assert.ok(saveErrorNode)
  assert.equal(saveErrorNode.props.error, null)

  const failedLoad = loadHydrated(settingsState({ loadError: { code: 'credentials-failed', message: '' } }))
  const failedLoadT = makeT(failedLoad.plugin)
  const failedLoadNodes = flattenTree(failedLoad.plugin.__test.GitSettingsPage({ t: failedLoadT }))
  assert.ok(failedLoadNodes.some((node) => node.type === failedLoad.plugin.__test.ActionError
    && node.props.message === failedLoadT('settings.loadFailed')))
  assert.equal(failedLoadNodes.some((node) => node.props?.name === 'credential-realm'), false)

  const removing = loadHydrated(settingsState({ removeItem: SETTINGS_ITEM }))
  const removingTree = removing.plugin.__test.GitSettingsPage({ t: makeT(removing.plugin) })
  const dialog = flattenTree(removingTree).find((node) => node.type === removing.plugin.__test.ConfirmDialog)
  assert.ok(dialog)
  assert.match(dialog.props.title, /github\.com/)
  assert.equal(dialog.props.confirmLabel, makeT(removing.plugin)('settings.removeConfirm'))
})

test('GitSettingsPage has a separate Security & scope tab that explains the credential boundary', () => {
  const { plugin } = loadHydrated(settingsState({ section: 'security' }))
  const t = makeT(plugin)
  const tree = plugin.__test.GitSettingsPage({ t })
  const nodes = flattenTree(tree)
  const tabs = nodes.filter((node) => node.type === 'button' && node.props.role === 'tab')
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props['aria-selected'], false)
  assert.equal(tabs[1].props['aria-selected'], true)
  assert.equal(tabs[0].props.tabIndex, -1)
  assert.equal(tabs[1].props.tabIndex, 0)
  assert.equal(tabs[0].props['aria-controls'], 'gst-settings-panel-credentials')
  assert.equal(tabs[1].props['aria-controls'], 'gst-settings-panel-security')
  const securityNode = nodes.find((node) => node.type === plugin.__test.SecurityModelPanel)
  assert.ok(securityNode)
  assert.equal(securityNode.props.hidden, false)
  const credentialsPanel = nodes.find((node) => node.props?.id === 'gst-settings-panel-credentials')
  assert.ok(credentialsPanel)
  assert.equal(credentialsPanel.props.hidden, true)
  assert.ok(nodes.some((node) => node.props?.className === 'gst-settingsColumns'))
  const panel = flattenTree(plugin.__test.SecurityModelPanel({ t }))
  assert.equal(panel.some((node) => node.props?.role === 'tabpanel' && node.props.id === 'gst-settings-panel-security'), true)
  assert.equal(panel.find((node) => node.props?.id === 'gst-settings-panel-security').props.tabIndex, 0)
  assert.equal(flattenTree(plugin.__test.SecurityModelPanel({ t, hidden: true })).find((node) => node.props?.id === 'gst-settings-panel-security').props.hidden, true)
  assert.equal(panel.filter((node) => node.props?.className === 'gst-securityFlowStep').length, 4)
  assert.equal(panel.filter((node) => node.props?.className === 'gst-securityFeature').length, 4)
  const panelText = nodeText(panel)
  assert.match(panelText, new RegExp(t('settings.flowTitle')))
  assert.match(panelText, new RegExp(t('settings.usage1Title')))
  assert.match(panelText, new RegExp(t('settings.usage2Title')))
  assert.match(panelText, new RegExp(t('settings.usage3Title')))
  assert.match(panelText, new RegExp(t('settings.scopeTitle')))
  assert.match(panelText, new RegExp(t('settings.scopeBody').slice(0, 24)))

  let prevented = 0
  tabs[1].props.onKeyDown({ key: 'ArrowLeft', preventDefault() { prevented += 1 } })
  tabs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() { prevented += 1 } })
  tabs[0].props.onKeyDown({ key: 'Home', preventDefault() { prevented += 1 } })
  tabs[1].props.onKeyDown({ key: 'End', preventDefault() { prevented += 1 } })
  tabs[0].props.onKeyDown({ key: 'Enter', preventDefault() { prevented += 1 } })
  assert.equal(prevented, 4)
  assert.equal(typeof tabs[0].props.onClick, 'function')
})

test('GitSettingsPage has an Entry position radio group that saves the placement', async () => {
  const initial = loadHydrated(settingsState())
  const t = makeT(initial.plugin)
  const nodes = flattenTree(initial.plugin.__test.GitSettingsPage({ t }))
  const card = nodes.find((node) => node.props?.className === 'gst-settingsCard gst-placementCard')
  assert.ok(card)
  assert.ok(nodes.some((node) => node.props?.role === 'radiogroup'))
  const radios = nodes.filter((node) => node.type === 'button' && node.props.role === 'radio')
  assert.equal(radios.length, 2)
  assert.equal(radios[0].props.id, 'gst-placement-option-more')
  assert.equal(radios[0].props['aria-checked'], true)
  assert.equal(radios[0].props.tabIndex, 0)
  assert.equal(radios[1].props.id, 'gst-placement-option-sidebar')
  assert.equal(radios[1].props['aria-checked'], false)
  assert.equal(radios[1].props.tabIndex, -1)
  assert.match(nodeText(radios[0]), new RegExp(t('placement.more')))
  assert.match(nodeText(radios[0]), new RegExp(t('placement.moreNote')))
  assert.match(nodeText(radios[1]), new RegExp(t('placement.sidebar')))
  assert.match(nodeText(radios[1]), new RegExp(t('placement.sidebarNote')))

  const styled = loadHydrated(settingsState({ placement: 'sidebar' }))
  const styledRadios = flattenTree(styled.plugin.__test.GitSettingsPage({ t: makeT(styled.plugin) }))
    .filter((node) => node.type === 'button' && node.props.role === 'radio')
  assert.equal(styledRadios[0].props['aria-checked'], false)
  assert.equal(styledRadios[1].props['aria-checked'], true)

  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, value: { sidebarPlacement: 'sidebar' } }),
    }
  }
  try {
    const live = loadHydrated(settingsState())
    const liveT = makeT(live.plugin)
    const liveRadios = flattenTree(live.plugin.__test.GitSettingsPage({ t: liveT }))
      .filter((node) => node.type === 'button' && node.props.role === 'radio')
    liveRadios[1].props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, '/api/dsh-git-tools/rpc')
    assert.deepEqual(requests[0].body, { op: 'uiSettingsUpdate', sidebarPlacement: 'sidebar' })
    assert.equal(live.plugin.__test.getSidebarPlacement(), 'sidebar')
  } finally {
    globalThis.fetch = originalFetch
  }

  const staleFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: false, error: { code: 'bad-input', message: 'Unknown operation.' } }),
  })
  try {
    const stale = loadHydrated(settingsState())
    const staleT = makeT(stale.plugin)
    const staleRadios = flattenTree(stale.plugin.__test.GitSettingsPage({ t: staleT }))
      .filter((node) => node.type === 'button' && node.props.role === 'radio')
    staleRadios[1].props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(stale.plugin.__test.getSidebarPlacement(), 'more')
  } finally {
    globalThis.fetch = staleFetch
  }

  const outdated = loadHydrated(settingsState({
    notice: { tone: 'error', code: 'ui-settings-outdated', raw: '' },
  }))
  const outdatedNodes = flattenTree(outdated.plugin.__test.GitSettingsPage({ t: makeT(outdated.plugin) }))
  const banner = outdatedNodes.find((node) => node.props?.feedback?.code === 'ui-settings-outdated')
  assert.ok(banner)
  assert.equal(banner.props.feedback.tone, 'error')
  assert.equal(banner.props.feedback.raw, '')

  const saving = loadHydrated(settingsState({ placementSaving: true }))
  const savingRadios = flattenTree(saving.plugin.__test.GitSettingsPage({ t: makeT(saving.plugin) }))
    .filter((node) => node.type === 'button' && node.props.role === 'radio')
  assert.equal(savingRadios.every((node) => node.props.disabled === true), true)
  assert.equal(savingRadios.every((node) => typeof node.props.onKeyDown === 'function'), true)
})

test('GitSettingsPage edits a named credential by id and remembers the default selector', async () => {
  const second = { id: 'cred-bbbbbbbbbbbbbbbbbbbb', label: 'Personal', realm: 'github.com', username: 'alice-personal', hasSecret: true }
  const withDefault = loadHydrated(settingsState({
    items: [SETTINGS_ITEM, second], defaultCredentialId: SETTINGS_ITEM.id,
  }))
  const t = makeT(withDefault.plugin)
  const nodes = flattenTree(withDefault.plugin.__test.GitSettingsPage({ t }))
  const defaultSelect = nodes.find((node) => node.type === 'select' && node.props.id === 'gst-default-credential')
  assert.ok(defaultSelect)
  assert.equal(defaultSelect.props.value, SETTINGS_ITEM.id)
  assert.deepEqual(
    flattenTree(defaultSelect).filter((node) => node.type === 'option').map((node) => node.props.value),
    ['', SETTINGS_ITEM.id, second.id],
  )
  assert.equal(nodes.filter((node) => node.props?.className === 'gst-credDefaultBadge').length, 1)
  assert.match(nodeText(defaultSelect), /Work GitHub — alice · github\.com/)
  assert.match(nodeText(defaultSelect), /Personal — alice-personal · github\.com/)
  assert.match(nodeText(nodes.find((node) => node.props?.className === 'gst-credDefaultLabel')), /Default credential/)
  assert.match(nodeText(nodes.find((node) => node.props?.id === 'gst-default-credential-hint')), /Used automatically/)

  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    if (body.op === 'credentialSetDefault') {
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { defaultCredentialId: body.id } }) }
    }
    if (body.op === 'credentialSave') {
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { ...SETTINGS_ITEM, label: body.label } }) }
    }
    if (body.op === 'credentialList') {
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { supported: true, items: [SETTINGS_ITEM, second], defaultCredentialId: second.id } }) }
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, value: {} }) }
  }
  try {
    defaultSelect.props.onChange({ target: { value: second.id } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(requests[0], { op: 'credentialSetDefault', id: second.id })

    requests.length = 0
    const editing = loadHydrated(settingsState({
      items: [SETTINGS_ITEM, second], defaultCredentialId: SETTINGS_ITEM.id,
      editingId: SETTINGS_ITEM.id, label: 'Work GitHub', realm: 'github.com', username: 'alice', secret: '',
    }))
    const editingNodes = flattenTree(editing.plugin.__test.GitSettingsPage({ t: makeT(editing.plugin) }))
    const form = editingNodes.find((node) => node.type === 'form')
    assert.ok(form)
    form.props.onSubmit({ preventDefault() {} })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(requests[0], {
      op: 'credentialSave', id: SETTINGS_ITEM.id, label: 'Work GitHub', realm: 'github.com', username: 'alice', secret: '',
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('project credential helpers choose only same-realm credentials and explain automatic choices', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const work = { id: 'cred-11111111111111111111', label: 'Work', realm: 'github.com', username: 'alice' }
  const personal = { id: 'cred-22222222222222222222', label: 'Personal', realm: 'github.com', username: 'alice-personal' }
  const gitlab = { id: 'cred-33333333333333333333', label: 'GitLab', realm: 'gitlab.example.com:8443', username: 'alice-gl' }
  const credentials = [work, personal, gitlab]
  assert.equal(plugin.__test.projectCredentialValue('github.com', {}, credentials), '')
  assert.equal(plugin.__test.projectCredentialValue('github.com', { 'github.com': 'none' }, credentials), 'none')
  assert.equal(plugin.__test.projectCredentialValue('github.com', { 'github.com': work.id }, credentials), work.id)
  // A credential whose realm is different is treated as no override for this host.
  assert.equal(plugin.__test.projectCredentialValue('github.com', { 'github.com': gitlab.id }, credentials), '')
  assert.match(plugin.__test.projectCredentialAutoLabel(t, 'github.com', credentials, personal.id), /default: Personal/)
  assert.match(plugin.__test.projectCredentialAutoLabel(t, 'gitlab.example.com:8443', credentials, personal.id), /only matching credential: GitLab/)
  assert.match(plugin.__test.projectCredentialAutoLabel(t, 'none.example', credentials, null), /no saved credential/)
  assert.match(plugin.__test.projectCredentialAutoLabel(t, 'github.com', [work, personal], null), /multiple credentials match/)
  assert.match(plugin.__test.credentialOptionLabel(work), /Work — alice · github\.com/)
  assert.match(plugin.__test.credentialOptionLabel({ ...work, label: '' }), /^alice — github\.com$/)
})

test('ProjectCredentialsCard offers one selector per HTTPS realm and saves the chosen credential', async () => {
  const work = { id: 'cred-11111111111111111111', label: 'Work', realm: 'github.com', username: 'alice', hasSecret: true }
  const personal = { id: 'cred-22222222222222222222', label: 'Personal', realm: 'github.com', username: 'alice-personal', hasSecret: true }
  const gitlab = { id: 'cred-33333333333333333333', label: 'GitLab', realm: 'gitlab.example.com:8443', username: 'alice-gl', hasSecret: true }
  const realms = [
    { realm: 'github.com', remotes: [{ name: 'origin', directions: ['fetch', 'push'] }] },
    { realm: 'gitlab.example.com:8443', remotes: [{ name: 'mirror', directions: ['fetch'] }] },
  ]
  const initial = [false, null, [work, personal, gitlab], personal.id, realms, { 'github.com': work.id, 'gitlab.example.com:8443': 'none' }, null, null, 0]
  const base = fakeReact()
  let index = 0
  const react = {
    ...base,
    useState(value) {
      const next = index < initial.length ? initial[index] : value
      index += 1
      return [next, () => {}]
    },
  }
  const { plugin } = loadBundle(react)
  const t = makeT(plugin)
  const tree = plugin.__test.ProjectCredentialsCard({ t, sessionId: 's1', snapshot: { fetchedAt: 1 } })
  const nodes = flattenTree(tree)
  assert.ok(nodes.some((node) => node.props?.className === 'gst-projectAuthList'))
  const selects = nodes.filter((node) => node.type === 'select' && String(node.props.className).includes('gst-projectAuthSelect'))
  assert.equal(selects.length, 2)
  assert.equal(selects[0].props.id, 'gst-project-auth-0')
  assert.equal(selects[0].props.value, work.id)
  assert.deepEqual(
    flattenTree(selects[0]).filter((node) => node.type === 'option').map((node) => node.props.value),
    ['', 'none', work.id, personal.id],
  )
  assert.match(nodeText(selects[0]), /Automatic — default: Personal/)
  assert.match(nodeText(selects[0]), /Git helpers only/)
  assert.match(nodeText(selects[0]), /Personal — alice-personal · github\.com \(default\)/)
  assert.equal(selects[1].props.value, 'none')
  assert.deepEqual(
    flattenTree(selects[1]).filter((node) => node.type === 'option').map((node) => node.props.value),
    ['', 'none', gitlab.id],
  )
  assert.match(nodeText(selects[1]), /Automatic — only matching credential: GitLab/)
  assert.match(nodeText(tree), /origin \(fetch \/ push\)/)
  assert.match(nodeText(tree), /mirror \(fetch\)/)
  assert.match(nodeText(nodes.find((node) => String(node.props?.className).includes('gst-projectAuthManage'))), /Manage credentials/)

  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push(JSON.parse(init.body))
    return { ok: true, status: 200, json: async () => ({ ok: true, value: { overrides: {} } }) }
  }
  try {
    selects[0].props.onChange({ target: { value: '' } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(requests, [{ op: 'projectAuthSet', sessionId: 's1', realm: 'github.com', value: null }])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('AuthPanel includes project credentials only when a Session is available', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const snapshot = { auth: { credentialHelpers: [], remotes: [], signing: {}, unknown: {} }, commits: [] }
  const withSession = flattenTree(plugin.__test.AuthPanel({ t, snapshot, sessionId: 's1' }))
  assert.ok(withSession.some((node) => node.type === plugin.__test.ProjectCredentialsCard))
  const withoutSession = flattenTree(plugin.__test.AuthPanel({ t, snapshot }))
  assert.equal(withoutSession.some((node) => node.type === plugin.__test.ProjectCredentialsCard), false)
})

test('GitSettingsPage guards an unsaved credential draft before returning to chat', () => {
  const dirtyReact = loadHydrated(settingsState({ realm: 'github.com', username: 'alice', secret: 'draft-secret' }))
  const dirtyT = makeT(dirtyReact.plugin)
  let backs = 0
  const dirtyTree = dirtyReact.plugin.__test.GitSettingsPage({
    t: dirtyT,
    onBackToChat: () => { backs += 1 },
  })
  const dirtyNodes = flattenTree(dirtyTree)
  const back = dirtyNodes.find((node) => node.type === 'button' && node.props.className === 'gst-settingsBack')
  assert.ok(back)
  back.props.onClick()
  assert.equal(backs, 0)
  assert.equal(dirtyNodes.some((node) => node.type === dirtyReact.plugin.__test.ConfirmDialog), false)

  const pendingReact = loadHydrated(settingsState({
    realm: 'github.com', username: 'alice', secret: 'draft-secret', pendingBack: true,
  }))
  const pendingT = makeT(pendingReact.plugin)
  const pendingTree = pendingReact.plugin.__test.GitSettingsPage({
    t: pendingT,
    onBackToChat: () => { backs += 1 },
  })
  const dialog = flattenTree(pendingTree).find((node) => node.type === pendingReact.plugin.__test.ConfirmDialog)
  assert.ok(dialog)
  assert.equal(dialog.props.title, pendingT('settings.leaveTitle'))
  assert.equal(dialog.props.confirmLabel, pendingT('settings.leaveConfirm'))
  assert.match(dialog.props.body, new RegExp(pendingT('settings.leaveBody').slice(0, 20)))
  dialog.props.onConfirm()
  assert.equal(backs, 1)
})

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
  assert.deepEqual(helper.splitFilePath('src/ui/client.js'), { dir: 'src/ui/', name: 'client.js' })
  assert.deepEqual(helper.splitFilePath('README.md'), { dir: '', name: 'README.md' })
  assert.deepEqual(helper.refChipOf('HEAD -> main'), { label: 'main', kind: 'head' })
  assert.deepEqual(helper.refChipOf('tag: v1.0'), { label: 'v1.0', kind: 'tag' })
  assert.deepEqual(helper.refChipOf('origin/main'), { label: 'origin/main', kind: 'ref' })
})

test('parseDiffLines assigns dual line numbers and resets at each hunk', () => {
  const { plugin } = loadBundle(fakeReact())
  const lines = plugin.__test.parseDiffLines([
    'diff --git a/a.txt b/a.txt',
    'index 111..222 100644',
    '--- a/a.txt',
    '+++ b/a.txt',
    '@@ -10,3 +10,4 @@',
    ' context',
    '-old',
    '+new',
    '+more',
    '\\ No newline at end of file',
  ].join('\n') + '\n')
  assert.equal(lines.find((line) => line.kind === 'file').oldNo, null)
  const ctx = lines.find((line) => line.text === ' context')
  assert.equal(ctx.oldNo, 10)
  assert.equal(ctx.newNo, 10)
  const del = lines.find((line) => line.text === '-old')
  assert.equal(del.oldNo, 11)
  assert.equal(del.newNo, null)
  const add = lines.find((line) => line.text === '+new')
  assert.equal(add.oldNo, null)
  assert.equal(add.newNo, 11)
  const more = lines.find((line) => line.text === '+more')
  assert.equal(more.newNo, 12)
})

test('parseDiffLines understands combined conflict diffs and content that looks like a header', () => {
  const { plugin } = loadBundle(fakeReact())
  const lines = plugin.__test.parseDiffLines([
    'diff --cc conflict.txt',
    'index 111,222..333',
    '--- a/conflict.txt',
    '+++ b/conflict.txt',
    '@@@ -1,1 -1,1 +1,5 @@@ function foo-123',
    '++<<<<<<< HEAD',
    ' +main',
    '++=======',
    '+ side',
    '  common',
    '--removed',
    '++>>>>>>> side',
  ].join('\n') + '\n')
  assert.equal(lines[0].kind, 'meta')
  assert.equal(lines[2].kind, 'file')
  assert.equal(lines[3].kind, 'file')
  assert.equal(lines[4].kind, 'hunk')
  assert.equal(lines[5].kind, 'add')
  assert.equal(lines[6].kind, 'add')
  assert.equal(lines[8].kind, 'add')
  assert.equal(lines[9].kind, 'ctx')
  assert.equal(lines[10].kind, 'del')
  assert.equal(lines[11].kind, 'add')
  assert.equal(lines[6].newNo, 2)
  assert.equal(lines[9].newNo, 5)
  assert.equal(lines[10].newNo, null)

  const unified = plugin.__test.parseDiffLines([
    'diff --git a/f b/f',
    '--- a/f',
    '+++ b/f',
    '@@ -1,1 +1,2 @@',
    '+++ content pretending to be a header',
  ].join('\n') + '\n')
  assert.equal(unified[4].kind, 'add')
  assert.equal(unified[4].newNo, 1)
  assert.equal(unified[4].text, '+++ content pretending to be a header')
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
    && String(node.props?.className).split(' ').includes('gst-fileGroup')).length, 2)
  const summary = nodes.find((node) => node.props?.className === 'gst-changeSummary')
  assert.ok(summary)
  const statusPills = flattenTree(summary).filter((node) => String(node.props?.className).includes('gst-statusPill'))
  assert.equal(statusPills.length, 2)
  assert.ok(statusPills.some((pill) => pill.props.className.includes('is-attention')
    && nodeText(pill).includes('2 unstaged')))
  assert.ok(statusPills.some((pill) => pill.props.className.includes('is-staged')
    && nodeText(pill).includes('1 staged')))
  const attentionGroupCount = nodes.find((node) => String(node.props?.className).includes('gst-count-attention'))
  assert.ok(attentionGroupCount)
  assert.equal(nodeText(attentionGroupCount), '2')
  const stagedGroupCount = nodes.find((node) => String(node.props?.className).includes('gst-count-staged'))
  assert.ok(stagedGroupCount)
  assert.equal(nodeText(stagedGroupCount), '1')
  const submit = nodes.find((node) => node.type === 'button' && node.props.type === 'submit')
  assert.ok(submit)
  const aiButton = nodes.find((node) => node.type === 'button' && String(node.props.className).includes('gst-aiSuggest'))
  assert.ok(aiButton)
  assert.equal(aiButton.props.type, 'button')
  assert.equal(aiButton.props.disabled, false)
  assert.equal(aiButton.props.title, t('commit.aiTitle'))
  assert.match(nodeText(aiButton), new RegExp(t('commit.aiSuggest')))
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
  const summaryInput = nodes.find((node) => node.type === 'input' && node.props.name === 'commit-summary')
  const descriptionInput = nodes.find((node) => node.type === 'textarea' && node.props.name === 'commit-description')
  const amendInput = nodes.find((node) => node.type === 'input' && node.props.type === 'checkbox')
  assert.ok(nodes.indexOf(summaryInput) < nodes.indexOf(descriptionInput))
  assert.ok(nodes.indexOf(descriptionInput) < nodes.indexOf(amendInput))
  assert.ok(nodes.indexOf(amendInput) < nodes.indexOf(submit))
  assert.match(nodeText(nodes.find((node) => node.props?.className === 'gst-stagedPill')), /1 staged/)
  const fieldLabels = nodes.filter((node) => node.props?.className === 'gst-fieldLabel')
  assert.equal(fieldLabels.length, 2)
  assert.match(nodeText(fieldLabels[0]), new RegExp(t('commit.summary') + '.*' + t('commit.required')))
  assert.match(nodeText(fieldLabels[1]), new RegExp(t('commit.description') + '.*' + t('commit.optional')))
})

test('ChangesPanel replaces the clean working tree with one clean stage and an amend path', () => {
  const { plugin } = loadBundle(fakeReact())
  const t = makeT(plugin)
  const snapshot = {
    state: 'ok',
    sessionId: 's1',
    fetchedAt: 100,
    head: { branch: 'main', detached: false, unborn: false, oid: 'a'.repeat(40) },
    changes: {
      counts: { staged: 0, modified: 0, untracked: 0, conflicts: 0 },
      total: 0,
      truncated: false,
      files: [],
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
  assert.equal(nodes.some((node) => node.type === 'form'), false)
  assert.ok(nodes.some((node) => node.props?.className === 'gst-cleanStage'))
  assert.match(nodeText(tree), new RegExp(t('commit.cleanHint')))
  assert.match(nodeText(tree), new RegExp(t('changes.empty')))
  assert.equal(nodeText(tree).includes(t('changes.selectHint')), false)
  assert.equal(nodes.some((node) => node.props?.name === 'commit-summary'), false)
  assert.equal(nodes.some((node) => node.props?.type === 'submit'), false)
  assert.equal(nodes.some((node) => node.props?.className === 'gst-stagedPill'), false)
  assert.equal(nodes.some((node) => String(node.props?.className).includes('gst-aiSuggest')), false)
  const amend = nodes.find((node) => node.type === 'button'
    && String(node.props.className).includes('gst-cleanAmend'))
  assert.ok(amend)
  assert.equal(nodeText(amend), t('commit.amendCleanAction'))
  assert.equal(amend.props.disabled, undefined)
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
  const conflictPill = nodes.find((node) => String(node.props?.className).includes('gst-statusPill')
    && node.props.className.includes('is-conflict'))
  assert.ok(conflictPill)
  assert.match(nodeText(conflictPill), /Conflicts/)
  assert.equal(nodes.some((node) => String(node.props?.className).includes('gst-statusPill')
    && node.props.className.includes('is-attention')), false)
  const conflictGroupCount = nodes.find((node) => String(node.props?.className).includes('gst-count-conflict'))
  assert.ok(conflictGroupCount)
  assert.equal(nodeText(conflictGroupCount), '1')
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
  const aiButton = buttons.find((node) => String(node.props.className).includes('gst-aiSuggest'))
  assert.ok(aiButton)
  assert.equal(aiButton.props.disabled, true)
  assert.equal(aiButton.props.title, t('commit.aiConflict'))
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
  const fetch = buttons.find((node) => String(node.props['aria-label']).startsWith(t('sync.fetch')))
  assert.ok(push && pull && fetch)
  assert.equal(buttons.filter((node) => String(node.props.className).split(' ').includes('gst-syncBtn')).length, 3)
  const glyphs = nodes.filter((node) => typeof node.type === 'function'
    && ['FetchGlyph', 'PullGlyph', 'PushGlyph'].includes(node.type.name))
  assert.equal(glyphs.length, 3)
  assert.ok(glyphs.every((node) => node.props.size === 16))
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
    'credentials-unavailable', 'credentials-failed', 'invalid-realm', 'invalid-username', 'invalid-secret',
    'ai-unavailable', 'ai-timeout', 'ai-failed', 'ai-bad-output', 'ai-no-staged', 'ai-diff-too-large', 'ai-stale',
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
