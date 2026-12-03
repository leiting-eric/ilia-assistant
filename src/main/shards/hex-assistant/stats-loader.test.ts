import { highestCandidateId, opggAugmentGrade } from '@shared/hex-assistant/stats'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { HexStatsLoader } from './stats-loader'

const bundleDir = resolve('resources/hex-assistant')
const current = { patch: '16.23.840.6595', rule: 'normal' }
const tencentBuild = '16.23.8406595+branch.releases-16-23.code.publictencent'
let cacheDir: string

beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'akari-hex-stats-'))
})

afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true })
})

it('opens the shipped Chinese dataset offline, separates rules, and leaves historic rates opt-in', async () => {
  await writeFile(join(cacheDir, 'normal.json.gz'), 'interrupted or damaged cache')
  const loader = new HexStatsLoader({
    bundleDir,
    cacheDir,
    request: async () => {
      throw new Error('offline')
    }
  })
  await loader.initialize()
  await loader.refreshChampion(157)

  expect(loader.catalog().find((a) => a.id === 1349)?.name).toBe('终极唤醒')
  expect(loader.champions().find((c) => c.id === 157)?.name).toBe('亚索')
  const view = loader.view(157, current)
  expect(view.rows.find((r) => r.id === 1349)).toMatchObject({
    wins: 3444,
    games: 6791,
    pickRate: null,
    grade: null
  })
  expect(
    loader.view(157, { ...current, rule: 'first-prismatic' }).rows.find((r) => r.id === 1349)
  ).toMatchObject({ wins: 2386, games: 4716 })
  const future = { ...current, patch: '16.24' }
  expect(loader.view(157, future).rows.every((r) => r.winRate === null)).toBe(true)
  const historic = loader.view(157, { ...future, includeHistorical: true })
  expect(historic.rows.find((r) => r.id === 1349)?.winRate).toBeCloseTo(3444 / 6791)
  expect(highestCandidateId(historic, [1349, 3078])).toBeNull()
  expect(highestCandidateId(view, [1349, 3078])).toBe(3078)
  expect(highestCandidateId(view, [1349, null, 3078])).toBeNull()
  expect(highestCandidateId(view, [1349, 3078, view.rows.find((r) => r.lowSample)!.id])).toBeNull()
})

it('matches Tencent release metadata to the holding-rate snapshot without ranking unknown or future builds', async () => {
  const loader = new HexStatsLoader({ cacheDir, bundleDir })
  await loader.initialize()
  const currentView = loader.view(157, { ...current, patch: tencentBuild })
  expect(currentView.applicable).toBe(true)
  expect(currentView.rows.find((r) => r.id === 1349)?.winRate).toBeCloseTo(3444 / 6791)
  for (const patch of [
    null,
    '0.0.0.0',
    '16.23.1+branch.releases-16-24.code.publictencent',
    'test-16.23',
    '16.23beta',
    '16.24.1+branch.releases-16-24.code.publictencent'
  ]) {
    const unknown = loader.view(157, { ...current, patch })
    expect(unknown.applicable).toBe(false)
    expect(unknown.rows.every((row) => row.winRate === null)).toBe(true)
    const history = loader.view(157, { ...current, patch, includeHistorical: true })
    expect(history.rows.find((r) => r.id === 1349)?.ranked).toBe(false)
  }
})

it('serves the selected hero and rule from AramHex alone with explicit offline and historical states', async () => {
  await writeFile(
    join(cacheDir, 'champion-157.json'),
    JSON.stringify({
      opgg: { fetchedAt: '2026-11-29T09:00:00.000Z', tiers: { 999999: 1 } }
    })
  )
  const loader = new HexStatsLoader({ cacheDir, bundleDir })
  await loader.initialize()

  const offline = loader.championAugments(157, 'normal', false, '16.24', false)
  expect(offline).toMatchObject({
    status: 'offline',
    patch: '16.23',
    gamePatch: null,
    championId: 157
  })
  expect(offline.date).not.toBe('')
  expect(offline.rows.find((r) => r.id === 1349)).toMatchObject({
    name: '终极唤醒',
    games: 6791,
    wins: 3444,
    winRate: 3444 / 6791
  })
  expect(offline.rows.some((r) => r.id === 999999 || 'grade' in r || 'pickRate' in r)).toBe(false)
  const otherHero = loader.championAugments(103, 'normal', true, tencentBuild, false)
  expect(otherHero.status).toBe('current')
  expect(otherHero.rows.length).toBeGreaterThan(0)
  expect(otherHero.rows).not.toEqual(offline.rows)
  expect(
    loader
      .championAugments(157, 'first-prismatic', true, tencentBuild, false)
      .rows.find((r) => r.id === 1349)?.games
  ).toBe(4716)
  for (const [patch, status] of [
    [null, 'unknown'],
    ['16.24', 'mismatch']
  ] as const) {
    const blocked = loader.championAugments(157, 'normal', true, patch, false)
    expect(blocked).toMatchObject({ status, gamePatch: patch, rows: [] })
    const historical = loader.championAugments(157, 'normal', true, patch, true)
    expect(historical.status).toBe(status)
    expect(historical.rows).toEqual(offline.rows)
  }
  const empty = new HexStatsLoader({ cacheDir, bundleDir: cacheDir })
  await empty.initialize()
  expect(empty.championAugments(157, 'normal', false, null, true)).toMatchObject({
    status: 'unavailable',
    rows: [],
    patch: ''
  })
})

it('retains every available field when one provider fails, including a real zero and missing percentages', async () => {
  const fixture = {
    code: 0,
    data: {
      result: JSON.stringify({
        dtstatdate: '20261129',
        augment_json_irank: '255:1|157|1349|255|0.0067|C#2|157|99871|255||S#3|157|99872|255|0|A'
      })
    }
  }
  const loader = new HexStatsLoader({
    cacheDir,
    bundleDir,
    request: async (url) =>
      String(url).includes('mlol.qt.qq.com')
        ? Response.json(fixture)
        : new Response('', { status: 503 })
  })
  await loader.initialize()
  await loader.refreshChampion(157)
  const restarted = new HexStatsLoader({ cacheDir, bundleDir })
  await restarted.initialize()
  const view = restarted.view(157, current)
  expect(view.rows.find((r) => r.id === 1349)).toMatchObject({
    pickRate: 0.0067,
    tencentDate: '2026-11-29',
    grade: 'C',
    wins: 3444,
    opggTier: null
  })
  expect(view.rows.find((r) => r.id === 99871)).toMatchObject({
    pickRate: null,
    grade: 'S',
    winRate: null
  })
  expect(view.rows.find((r) => r.id === 99872)?.pickRate).toBe(0)
  expect(highestCandidateId(view, [1349, 3078, 99871])).toBeNull()
})

it('keeps each OP.GG metric independent across refreshes, older caches and rule changes', async () => {
  const legacy = { fetchedAt: '2026-11-29T09:00:00.000Z', tiers: { 1349: 3 } }
  await writeFile(join(cacheDir, 'champion-157.json'), JSON.stringify({ opgg: legacy }))
  const loader = new HexStatsLoader({
    cacheDir,
    bundleDir,
    allowReference: (source) => source === 'opgg',
    request: async () =>
      Response.json({
        data: [
          { id: 1349, tier: 0, performance: 79.36, popular: 0 },
          { id: 999999, tier: null, performance: 0 },
          { id: 999998, popular: 0.2 },
          { id: 999997, tier: 6 }
        ]
      })
  })
  await loader.initialize()
  expect(loader.view(157, current).rows.find((row) => row.id === 1349)).toMatchObject({
    opggTier: 3,
    opggPerformance: null,
    opggPopular: null
  })
  await loader.refreshChampion(157)
  const restarted = new HexStatsLoader({ cacheDir, bundleDir })
  await restarted.initialize()
  const rows = restarted.view(157, current).rows
  expect(rows.find((row) => row.id === 1349)).toMatchObject({
    opggTier: 0,
    opggPerformance: 79.36,
    opggPopular: 0,
    grade: null,
    pickRate: null
  })
  expect(rows.find((row) => row.id === 999999)).toMatchObject({
    opggTier: null,
    opggPerformance: 0,
    opggPopular: null,
    winRate: null
  })
  expect(rows.find((row) => row.id === 999998)).toMatchObject({
    opggTier: null,
    opggPerformance: null,
    opggPopular: 0.2,
    pickRate: null
  })
  expect(rows.find((row) => row.id === 999997)).toMatchObject({
    opggTier: 6,
    opggPerformance: null,
    opggPopular: null
  })
  const event = restarted.view(157, { ...current, rule: 'first-prismatic' })
  expect(event.opggFetchedAt).toBeNull()
  expect(event.rows.find((row) => row.id === 1349)).toMatchObject({
    opggTier: null,
    opggPerformance: null,
    opggPopular: null
  })
  expect(event.rows.some((row) => row.id === 999999)).toBe(false)
})

it('maps all OP.GG augment tiers to the shared letter scale', () => {
  expect([0, 1, 2, 3, 4, 5, 6].map(opggAugmentGrade)).toEqual(['S', 'A', 'B', 'C', 'D', 'E', 'F'])
  expect([null, undefined, -1, 3.5, 7].map(opggAugmentGrade)).toEqual([
    null,
    null,
    null,
    null,
    null
  ])
})

it('validates a complete update before activating it and keeps the previous generation after a bad hash', async () => {
  const files: Record<string, unknown> = {
    'meta.json': { patch: '16.24', mode: 'normal', snapshot_at: '2026-11-29T09:00:00+08:00' },
    'heroes.json': { 157: { name: '亚索', games: 8000 } },
    'augments.json': { 1349: { name: '终极唤醒', rarity: 'gold' } },
    'hero_augments.json': { 157: { 1349: { wins: 0, games: 3001, low_sample: false } } }
  }
  const digests = Object.fromEntries(
    Object.entries(files).map(([key, value]) => {
      const serialized = JSON.stringify(value)
      return [
        key,
        {
          size: Buffer.byteLength(serialized),
          sha256: createHash('sha256').update(serialized).digest('hex')
        }
      ]
    })
  )
  let bad = true
  const request: typeof fetch = async (url) => {
    const name = new URL(String(url)).pathname.split('/').at(-1)!
    if (name === 'index.json')
      return Response.json({
        datasets: [
          {
            seq: 23,
            patch: '16.24',
            mode: 'normal',
            path: 'patches/16.24/normal',
            schema_version: 1,
            snapshot_at: '2026-11-29T09:00:00+08:00',
            files: digests
          }
        ]
      })
    return Response.json(bad && name === 'hero_augments.json' ? {} : files[name])
  }
  const loader = new HexStatsLoader({ cacheDir, bundleDir, request })
  await loader.initialize()
  await expect(loader.refreshSnapshot()).rejects.toThrow('校验失败')
  expect(loader.view(157, current).seq).toBe(22)
  bad = false
  await loader.refreshSnapshot()
  const restarted = new HexStatsLoader({ cacheDir, bundleDir })
  await restarted.initialize()
  for (const instance of [loader, restarted]) {
    const samePatch = instance.view(157, current)
    expect(samePatch.applicable).toBe(true)
    expect(samePatch.rows.find((row) => row.id === 1349)?.wins).toBe(3444)
  }
  expect(restarted.view(157, { patch: '16.24', rule: 'normal' }).rows[0]).toMatchObject({
    winRate: 0,
    games: 3001,
    lowSample: false
  })
})
