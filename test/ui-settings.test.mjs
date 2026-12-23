import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { handleRpc, RPC_PATH } from '../lib/index.js'
import {
  createUiSettings,
  DEFAULT_UI_SETTINGS,
  defaultUiSettingsPath,
  normalizeSidebarPlacement,
  normalizeUiSettings,
} from '../lib/ui-settings.js'

function makeRequest({ body } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body, 'utf8')])
  req.method = 'POST'
  req.url = RPC_PATH
  req.headers = {
    host: '127.0.0.1:3080',
    'content-type': 'application/json',
  }
  return req
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    headersSent: false,
    body: '',
    ended: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
      this.headersSent = true
    },
    end(chunk) {
      this.ended = true
      this.body = chunk === undefined ? '' : String(chunk)
    },
  }
}

async function callRpc(payload, options) {
  const res = makeResponse()
  await handleRpc({}, makeRequest({ body: JSON.stringify(payload) }), res, options)
  return { res, json: JSON.parse(res.body) }
}

async function makeManager(t, overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-git-tools-ui-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const settingsPath = join(dir, 'nested', 'ui-settings.json')
  return { dir, settingsPath, settings: createUiSettings({ settingsPath, ...overrides }) }
}

test('UI settings default to More and validate the placement value', () => {
  assert.deepEqual(DEFAULT_UI_SETTINGS, { sidebarPlacement: 'more' })
  assert.equal(normalizeSidebarPlacement('sidebar'), 'sidebar')
  assert.equal(normalizeSidebarPlacement('more'), 'more')
  assert.equal(normalizeSidebarPlacement('elsewhere'), 'more')
  assert.equal(normalizeSidebarPlacement('elsewhere', 'sidebar'), 'sidebar')

  const warnings = []
  assert.deepEqual(normalizeUiSettings(undefined, { sidebarPlacement: 'sidebar' }), { sidebarPlacement: 'sidebar' })
  assert.deepEqual(normalizeUiSettings({ sidebarPlacement: 'sidebar' }, DEFAULT_UI_SETTINGS), { sidebarPlacement: 'sidebar' })
  assert.deepEqual(
    normalizeUiSettings({ sidebarPlacement: 'elsewhere' }, { sidebarPlacement: 'sidebar' }, (message) => warnings.push(message)),
    { sidebarPlacement: 'sidebar' },
  )
  assert.equal(warnings.length, 1)
  assert.deepEqual(normalizeUiSettings([], { sidebarPlacement: 'sidebar' }, (message) => warnings.push(message)), { sidebarPlacement: 'sidebar' })
  assert.equal(warnings.length, 2)
  assert.match(defaultUiSettingsPath(), /\.dsh[\\/]cache[\\/]dsh-git-tools[\\/]ui-settings\.json$/)
})

test('createUiSettings persists the sidebar placement and survives a new manager', async (t) => {
  const { settingsPath, settings } = await makeManager(t)
  assert.deepEqual(await settings.load(), { sidebarPlacement: 'more' })
  assert.deepEqual(await settings.update({ sidebarPlacement: 'sidebar' }), { sidebarPlacement: 'sidebar' })
  assert.equal(await readFile(settingsPath, 'utf8'), '{\n  "sidebarPlacement": "sidebar"\n}\n')

  const reloaded = createUiSettings({ settingsPath })
  assert.deepEqual(await reloaded.load(), { sidebarPlacement: 'sidebar' })
  assert.deepEqual(reloaded.snapshot(), { sidebarPlacement: 'sidebar' })
  // An invalid update falls back to the current valid value.
  assert.deepEqual(await reloaded.update({ sidebarPlacement: 'somewhere else' }), { sidebarPlacement: 'sidebar' })
  assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), { sidebarPlacement: 'sidebar' })
})

test('createUiSettings keeps its current value when the preference file cannot be written', async (t) => {
  const { dir, settings } = await makeManager(t)
  await settings.load()
  const blocker = join(dir, 'not-a-directory')
  await writeFile(blocker, 'file')
  const broken = createUiSettings({ settingsPath: join(blocker, 'ui-settings.json') })
  await broken.load()
  await assert.rejects(() => broken.update({ sidebarPlacement: 'sidebar' }))
  assert.deepEqual(broken.snapshot(), { sidebarPlacement: 'more' })
})

test('uiSettings RPC operations need no Session and persist the preference', async (t) => {
  const { settingsPath, settings } = await makeManager(t)

  const initial = await callRpc({ op: 'uiSettingsGet' }, { uiSettings: settings })
  assert.equal(initial.res.statusCode, 200)
  assert.deepEqual(initial.json, { ok: true, value: { sidebarPlacement: 'more' } })

  const updated = await callRpc({ op: 'uiSettingsUpdate', sidebarPlacement: 'sidebar' }, { uiSettings: settings })
  assert.equal(updated.res.statusCode, 200)
  assert.deepEqual(updated.json, { ok: true, value: { sidebarPlacement: 'sidebar' } })
  assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), { sidebarPlacement: 'sidebar' })
  const sameManager = await callRpc({ op: 'uiSettingsGet' }, { uiSettings: settings })
  assert.deepEqual(sameManager.json, { ok: true, value: { sidebarPlacement: 'sidebar' } })

  const reloaded = createUiSettings({ settingsPath })
  const afterReload = await callRpc({ op: 'uiSettingsGet' }, { uiSettings: reloaded })
  assert.deepEqual(afterReload.json, { ok: true, value: { sidebarPlacement: 'sidebar' } })

  const invalid = await callRpc({ op: 'uiSettingsUpdate', sidebarPlacement: 'nowhere' }, { uiSettings: settings })
  assert.deepEqual(invalid.json, { ok: true, value: { sidebarPlacement: 'sidebar' } })

  const unavailable = await callRpc({ op: 'uiSettingsGet' })
  assert.equal(unavailable.res.statusCode, 200)
  assert.equal(unavailable.json.ok, false)
  assert.equal(unavailable.json.error.code, 'ui-settings-failed')
})

test('apply still registers one route for both repository and UI-settings operations', async () => {
  const routes = []
  const ctx = {
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    effect(fn) {
      return fn()
    },
    get() {
      return undefined
    },
  }
  const { apply } = await import('../lib/index.js')
  apply(ctx)
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, RPC_PATH)
  assert.equal(routes[0].auth, 'required')
  assert.equal(typeof routes[0].handler, 'function')
})
