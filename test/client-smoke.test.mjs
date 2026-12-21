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
  assert.equal(main.options.key, 'git-source-tree')
  assert.equal(main.options.locale, 'dsh-git-tools')
  assert.equal(sidebar.options.id, 'git-source-tree')
  assert.equal(typeof sidebar.options.order, 'number')
  assert.equal(typeof sidebar.options.label, 'function')
  assert.equal(sidebar.options.label(), 'Source tree')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(view.options.id, 'git-source-tree')
  assert.equal(view.options.order, 20)
  assert.equal(view.options.locale, 'dsh-git-tools')
  assert.equal(view.options.label(), 'Source tree')
  assert.equal(typeof view.component, 'function')

  const icon = sidebar.component({ size: 16, active: true })
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props.width, 16)
  assert.equal(icon.props['aria-hidden'], 'true')

  active = 'zh-TW'
  assert.equal(sidebar.options.label(), 'Source tree')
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
    '--dsw-alias-bg-overlay', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill', '--dsh-frame-top-clearance', '--dsh-composer-height',
    '--gst-text-add', '--gst-text-del', '--gst-text-warn',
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
