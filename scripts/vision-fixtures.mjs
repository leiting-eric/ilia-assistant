/**
 * Exercise the actual Windows OCR helper using user-supplied copies of ARAMGG's
 * public screenshot test set and AramHex's augment dictionary. No game required.
 * Node 24: node scripts/vision-fixtures.mjs <fixtures/augment-ocr> <augments.json>
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createSlotMatcher } from '../src/main/shards/hex-assistant/vision-match.ts'

const [fixtures, dictionary] = process.argv.slice(2)
if (!fixtures || !dictionary || process.platform !== 'win32') {
  throw new Error(
    'Run on Windows: node scripts/vision-fixtures.mjs <fixtures/augment-ocr> <augments.json>'
  )
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(fixtures, 'manifest.json'), 'utf8'))
const names = Object.entries(JSON.parse(readFileSync(dictionary, 'utf8'))).map(([id, row]) => ({
  id: Number(id),
  name: row.name
}))
// The reference captures span multiple patches, including retired augment names.
for (const capture of manifest) {
  capture.expectedNames.forEach((name, i) => names.push({ id: capture.expectedIds[i], name }))
}

const match = createSlotMatcher(names)
// An offline 1080p rendered panel with isolated two-character titles and an empty middle slot.
// Verify its names against the supplied data catalog, including the reported augment 1311.
const captures = [
  ...manifest,
  {
    file: join(root, 'scripts', 'fixtures', 'hex-vision', 'short-titles.png'),
    expectedIds: [1311, null, 1358],
    expectedCardCount: 2
  }
]
for (const capture of captures) {
  const result = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'RemoteSigned',
      '-File',
      join(root, 'resources', 'hex-vision', 'scan.ps1'),
      '-ImagePath',
      resolve(fixtures, capture.file)
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 20000 }
  )
  const { titles, alternate, focused } = JSON.parse(result)
  const slots = titles.map((title, i) => match([title, alternate?.[i] ?? ''], focused?.[i]))

  const count = capture.expectedSlotCount ?? 3
  assert.equal(slots.length, count, capture.file)
  let recognized = 0
  slots.forEach((id, i) => {
    if (id === null) return
    assert.equal(id, capture.expectedIds[i], capture.file + ' wrong slot ' + (i + 1))
    recognized++
  })
  assert.equal(recognized, capture.expectedCardCount, capture.file + ' insufficient recognition')
  console.log(capture.file, JSON.stringify(slots))
}
