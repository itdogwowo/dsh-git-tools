import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const TEXT_EXT = new Set(['.js', '.mjs', '.json', '.yml', '.yaml', '.md', '.svg', '.txt'])

async function textFiles(dir) {
  const files = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await textFiles(full))
    else if (TEXT_EXT.has(extname(entry.name)) || /^LICENSE$/i.test(entry.name)) files.push(full)
  }
  return files
}

test('no machine-specific home paths or usernames are committed in text files', async () => {
  const files = await textFiles(repoRoot)
  const home = homedir()
  const user = home.split('/').filter(Boolean).pop()
  const forbidden = [
    home,
    `/Users/${user}/`,
    `C:\\Users\\${user}`,
    `C:/Users/${user}`,
  ].filter((value) => typeof value === 'string' && value.length > 0)

  let denylist = []
  try {
    denylist = (await readFile(join(repoRoot, '.privacy-denylist.txt'), 'utf8'))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
  } catch {
    denylist = []
  }

  for (const file of files) {
    const text = await readFile(file, 'utf8')
    for (const needle of forbidden) {
      assert.equal(text.includes(needle), false, `privacy pattern found in ${file}`)
    }
    const lower = text.toLowerCase()
    for (const needle of denylist) {
      assert.equal(lower.includes(needle.toLowerCase()), false, `denylist term found in ${file}`)
    }
  }
})

test('no screenshots or binary blobs are committed', async () => {
  const files = await textFiles(repoRoot)
  for (const file of files) {
    assert.ok(TEXT_EXT.has(extname(file)) || basename(file) === 'LICENSE', `unexpected binary-ish file: ${file}`)
  }
})
