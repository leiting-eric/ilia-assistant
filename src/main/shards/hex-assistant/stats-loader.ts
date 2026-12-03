import {
  type AramHexChampionStats,
  type AramHexRule,
  type HexReferences,
  type HexSnapshot,
  type HexStatsOptions,
  buildHexStatsView,
  gamePatch
} from '@shared/hex-assistant/stats'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { z } from 'zod'

const compress = promisify(gzip)
const decompress = promisify(gunzip)
const upstream = 'https://raw.githubusercontent.com/czgreat/aramhex-data/'
const maxFileSize = 20 * 1024 * 1024
const ruleSchema = z.enum(['normal', 'first-prismatic'])
const patchSchema = z.string().regex(/^\d+\.\d+$/)
const idSchema = z.string().regex(/^\d+$/)
const countSchema = z
  .object({
    games: z.number().int().nonnegative(),
    wins: z.number().int().nonnegative(),
    low_sample: z.boolean()
  })
  .refine((r) => r.wins <= r.games)
const heroesSchema = z.record(
  idSchema,
  z.object({ name: z.string(), games: z.number().int().positive() })
)
const augmentsSchema = z.record(idSchema, z.object({ name: z.string(), rarity: z.string() }))
const countsSchema = z.record(idSchema, z.record(idSchema, countSchema))
const snapshotSchema = z.object({
  seq: z.number().int().positive(),
  patch: patchSchema,
  rule: ruleSchema,
  date: z.string().datetime({ offset: true }),
  builds: z.array(z.string()),
  heroes: heroesSchema,
  augments: augmentsSchema,
  counts: countsSchema,
  excluded: z.array(z.number().int()),
  provisional: z.array(z.number().int())
})

const manifestSchema = z.object({
  schema_version: z.literal(1),
  seq: z.number().int().positive(),
  patch: patchSchema,
  mode: ruleSchema,
  path: z.string(),
  snapshot_at: z.string().datetime({ offset: true }),
  files: z.record(
    z.string(),
    z.object({
      size: z.number().int().positive().max(maxFileSize),
      sha256: z.string().regex(/^[a-f0-9]{64}$/)
    })
  )
})
type Manifest = z.infer<typeof manifestSchema>

const opggMetricSchema = z.number().nullable().catch(null)
const opggMetricsSchema = z.object({ performance: opggMetricSchema, popular: opggMetricSchema })

const referencesSchema = z.object({
  tencent: z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      rows: z.record(
        idSchema,
        z.object({
          grade: z.string().nullable(),
          pickRate: z.number().min(0).max(1).nullable(),
          rank: z.number().int().positive()
        })
      )
    })
    .optional(),
  opgg: z
    .object({
      fetchedAt: z.string().datetime(),
      tiers: z.record(idSchema, z.number().int().nonnegative()),
      metrics: z.record(idSchema, opggMetricsSchema).optional()
    })
    .optional()
})

export interface HexStatsLoaderOptions {
  cacheDir: string
  bundleDir: string
  request?: typeof fetch
  allowReference?: (source: 'qq101' | 'opgg') => boolean
}

async function atomicWrite(file: string, data: string | Buffer) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, data, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

function tencentReference(
  body: unknown,
  championId: number
): NonNullable<HexReferences['tencent']> {
  const envelope = z
    .object({ code: z.literal(0), data: z.object({ result: z.string() }) })
    .parse(body)
  const data = z
    .object({
      dtstatdate: z.string().regex(/^\d{8}$/),
      augment_json_irank: z.string()
    })
    .parse(JSON.parse(envelope.data.result))
  const entries = data.augment_json_irank.split('&').find((group) => group.startsWith('255:'))
  if (!entries) throw new Error('腾讯英雄强化评级暂不可用')

  const rows: NonNullable<HexReferences['tencent']>['rows'] = {}
  for (const entry of entries.slice(4).split('#')) {
    const [rank, hero, id, , pick, grade] = entry.split('|')
    if (Number(hero) !== championId || !/^\d+$/.test(id) || !/^[1-9]\d*$/.test(rank)) continue
    const rate = pick?.trim() ? Number(pick) : NaN
    rows[id] = {
      rank: Number(rank),
      pickRate: Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : null,
      grade: grade && /^[A-Z][+-]?$/.test(grade) ? grade : null
    }
  }

  if (!Object.keys(rows).length) throw new Error('腾讯未返回此英雄的强化记录')
  return { rows, date: data.dtstatdate.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') }
}

export class HexStatsLoader {
  private readonly _options: HexStatsLoaderOptions
  private readonly _snapshots = new Map<string, HexSnapshot>()
  private readonly _bundled = new Map<string, HexSnapshot>()
  private readonly _previous = new Map<string, HexSnapshot>()
  private _catalog: HexSnapshot['augments'] = {}
  private readonly _references = new Map<number, HexReferences>()
  private readonly _referenceJobs = new Map<number, Promise<void>>()
  private readonly _lastAttempt = new Map<number, number>()
  private _snapshotJob: Promise<void> | null = null
  private _initialized: Promise<void> | null = null

  constructor(options: HexStatsLoaderOptions) {
    this._options = options
  }

  initialize() {
    return (this._initialized ??= this._initialize())
  }

  private async _initialize() {
    await mkdir(this._options.cacheDir, { recursive: true })
    await Promise.all(
      ruleSchema.options.map(async (rule) => {
        const name = rule + '.json.gz'
        const candidates = await Promise.allSettled(
          [this._options.bundleDir, this._options.cacheDir].map(async (dir) => {
            const blob = await readFile(join(dir, name))
            const bytes = await decompress(blob, { maxOutputLength: maxFileSize })
            const snapshot = snapshotSchema.parse(JSON.parse(bytes.toString('utf8')))
            if (snapshot.rule !== rule) throw new Error('海斗规则不匹配')
            return snapshot
          })
        )
        if (candidates[0].status === 'fulfilled') this._bundled.set(rule, candidates[0].value)
        for (const candidate of candidates) {
          if (candidate.status === 'fulfilled') this._activate(candidate.value)
        }
      })
    )

    for (const dir of [this._options.bundleDir, this._options.cacheDir]) {
      try {
        const raw = await readFile(join(dir, 'tencent-catalog.json'), 'utf8')
        this._catalog = { ...this._catalog, ...augmentsSchema.parse(JSON.parse(raw)) }
      } catch {
        // Names in the validated stats snapshot remain available independently.
      }
    }
    for (const file of await readdir(this._options.cacheDir)) {
      const match = file.match(/^champion-(\d+)\.json$/)
      if (!match) continue
      try {
        const value = await readFile(join(this._options.cacheDir, file), 'utf8')
        this._references.set(Number(match[1]), referencesSchema.parse(JSON.parse(value)))
      } catch {
        // Damaged reference caches are replaced when that champion is next selected.
      }
    }
  }

  private _activate(snapshot: HexSnapshot) {
    const previous = this._snapshots.get(snapshot.rule)
    if (previous && previous.seq >= snapshot.seq) return
    if (previous && previous.patch !== snapshot.patch) this._previous.set(snapshot.rule, previous)
    this._snapshots.set(snapshot.rule, snapshot)
  }

  private _selectSnapshot(rule: string, version: string | null) {
    const latest = this._snapshots.get(rule)
    const patch = gamePatch(version)
    const match = [latest, this._previous.get(rule), this._bundled.get(rule)].find(
      (snapshot) => snapshot?.patch === patch
    )
    return match ?? latest
  }

  view(championId: number, options: HexStatsOptions) {
    return buildHexStatsView(
      this._selectSnapshot(options.rule, options.patch),
      championId,
      options,
      this._references.get(championId),
      this._catalog
    )
  }

  championAugments(
    championId: number,
    rule: AramHexRule,
    connected: boolean,
    clientPatch: string | null,
    includeHistorical: boolean
  ): AramHexChampionStats {
    const patch = connected ? gamePatch(clientPatch) : null
    const snapshot = this._selectSnapshot(rule, patch)
    const view = buildHexStatsView(
      snapshot,
      championId,
      {
        patch,
        rule,
        includeHistorical: includeHistorical || !connected
      },
      {},
      this._catalog
    )

    let status: AramHexChampionStats['status'] = 'current'
    if (!snapshot) status = 'unavailable'
    else if (!connected) status = 'offline'
    else if (!patch) status = 'unknown'
    else if (!view.applicable) status = 'mismatch'

    return {
      championId,
      rule,
      gamePatch: patch,
      patch: view.patch,
      date: view.date,
      status,
      rows: view.rows.map(({ id, name, rarity, wins, games, winRate, lowSample }) => ({
        id,
        name,
        rarity,
        wins,
        games,
        winRate,
        lowSample
      }))
    }
  }

  catalog() {
    const items = new Map<number, string>()
    for (const data of this._availableSnapshots()) {
      for (const [id, item] of Object.entries(data.augments)) items.set(Number(id), item.name)
    }
    for (const [id, item] of Object.entries(this._catalog)) items.set(Number(id), item.name)
    return Array.from(items, ([id, name]) => ({ id, name }))
  }

  champions() {
    const heroes = new Map<number, string>()
    for (const snapshot of this._availableSnapshots()) {
      for (const [id, hero] of Object.entries(snapshot.heroes)) heroes.set(Number(id), hero.name)
    }
    return Array.from(heroes, ([id, name]) => ({ id, name }))
  }

  private _availableSnapshots() {
    return new Set([
      ...this._bundled.values(),
      ...this._previous.values(),
      ...this._snapshots.values()
    ])
  }

  refreshSnapshot() {
    return (this._snapshotJob ??= this._refreshSnapshot().finally(() => {
      this._snapshotJob = null
    }))
  }

  private async _refreshSnapshot() {
    await this.initialize()
    const [statistics] = await Promise.allSettled([this._refreshCounts(), this._refreshCatalog()])
    if (statistics.status === 'rejected') throw statistics.reason
  }

  private async _refreshCatalog() {
    if (this._options.allowReference?.('qq101') === false) return
    const buffer = await this._download(
      'https://game.gtimg.cn/images/lol/act/img/js/kiwi/kiwi_augments.json'
    )
    const source = z
      .array(
        z.object({
          augmentID: z.number().int().positive(),
          name_cn: z.string(),
          mode: z.string(),
          level: z.string()
        })
      )
      .parse(JSON.parse(buffer.toString('utf8')))
    const catalog: HexSnapshot['augments'] = {}
    const rarities: Record<string, string> = {
      kPrismatic: 'prismatic',
      kGold: 'gold',
      kSilver: 'silver'
    }
    for (const entry of source) {
      if (entry.name_cn.trim() && entry.mode.split(',').some((mode) => mode.trim() === 'KIWI')) {
        catalog[entry.augmentID] = {
          name: entry.name_cn.trim(),
          rarity: rarities[entry.level] ?? ''
        }
      }
    }
    if (!Object.keys(catalog).length) throw new Error('英雄联盟资料未返回海斗强化名称')
    await atomicWrite(join(this._options.cacheDir, 'tencent-catalog.json'), JSON.stringify(catalog))
    this._catalog = catalog
  }

  private async _refreshCounts() {
    const buffer = await this._download(upstream + 'main/index.json')
    const index = z
      .object({ datasets: z.array(z.unknown()) })
      .parse(JSON.parse(buffer.toString('utf8')))
    const active = new Map<string, Manifest>()
    for (const entry of index.datasets) {
      const result = manifestSchema.safeParse(entry)
      if (!result.success) continue
      const manifest = result.data
      if (manifest.path !== 'patches/' + manifest.patch + '/' + manifest.mode) continue
      if (manifest.seq > (active.get(manifest.mode)?.seq ?? 0)) active.set(manifest.mode, manifest)
    }
    if (!active.size) throw new Error('未找到兼容的海斗数据版本')

    for (const manifest of active.values()) {
      if (manifest.seq <= (this._snapshots.get(manifest.mode)?.seq ?? 0)) continue
      const load = async (name: string) => {
        const info = manifest.files[name]
        if (!info) throw new Error('统计清单缺少 ' + name)
        const content = await this._download(
          upstream + 'data-v' + manifest.seq + '/' + manifest.path + '/' + name
        )
        if (
          content.length !== info.size ||
          createHash('sha256').update(content).digest('hex') !== info.sha256
        ) {
          throw new Error('统计快照校验失败：' + name)
        }
        return JSON.parse(content.toString('utf8')) as unknown
      }
      const [metadata, heroes, augments, counts] = await Promise.all(
        ['meta.json', 'heroes.json', 'augments.json', 'hero_augments.json'].map(load)
      )
      const meta = z
        .object({
          patch: z.literal(manifest.patch),
          mode: z.literal(manifest.mode),
          snapshot_at: z.literal(manifest.snapshot_at),
          builds: z.array(z.string()).default([]),
          excluded_augments: z.record(idSchema, z.unknown()).default({}),
          provisional_augments: z.record(idSchema, z.unknown()).default({})
        })
        .parse(metadata)
      const snapshot = snapshotSchema.parse({
        seq: manifest.seq,
        patch: meta.patch,
        rule: meta.mode,
        date: meta.snapshot_at,
        builds: meta.builds,
        heroes,
        augments,
        counts,
        excluded: Object.keys(meta.excluded_augments).map(Number),
        provisional: Object.keys(meta.provisional_augments).map(Number)
      })
      const target = join(this._options.cacheDir, meta.mode + '.json.gz')
      await atomicWrite(target, await compress(JSON.stringify(snapshot)))
      this._activate(snapshot)
    }
  }

  refreshChampion(championId: number) {
    if (!Number.isSafeInteger(championId) || championId <= 0) return Promise.resolve()
    const active = this._referenceJobs.get(championId)
    if (active) return active
    if (Date.now() - (this._lastAttempt.get(championId) ?? 0) < 60_000) return Promise.resolve()

    this._lastAttempt.set(championId, Date.now())
    const job = this._refreshChampion(championId).finally(() =>
      this._referenceJobs.delete(championId)
    )
    this._referenceJobs.set(championId, job)
    return job
  }

  private async _refreshChampion(championId: number) {
    await this.initialize()
    const previous = this._references.get(championId) ?? {}
    const requests: Promise<Partial<HexReferences>>[] = []
    if (this._options.allowReference?.('qq101') !== false) {
      requests.push(
        this._download(
          'https://mlol.qt.qq.com/go/battle_info/odp_proxy/fuwen_hero_rank?championid=' +
            championId,
          { Referer: 'https://101.qq.com/' }
        ).then((buffer) => ({
          tencent: tencentReference(JSON.parse(buffer.toString('utf8')), championId)
        }))
      )
    }
    if (this._options.allowReference?.('opgg') !== false) {
      requests.push(
        this._download(
          'https://lol-api-champion.op.gg/api/contents/stats/champions/' +
            championId +
            '/aram-augments'
        ).then((buffer) => {
          const data = z
            .object({
              data: z
                .array(
                  opggMetricsSchema.extend({
                    id: z.number().int().positive(),
                    tier: z.number().int().min(0).max(6).nullable().catch(null)
                  })
                )
                .min(1)
            })
            .parse(JSON.parse(buffer.toString('utf8')))
          const tiers: Record<string, number> = {}
          const metrics: Record<string, z.infer<typeof opggMetricsSchema>> = {}
          for (const { id, tier, performance, popular } of data.data) {
            if (tier !== null) tiers[id] = tier
            if (performance !== null || popular !== null) metrics[id] = { performance, popular }
          }
          return { opgg: { tiers, metrics, fetchedAt: new Date().toISOString() } }
        })
      )
    }

    const results = await Promise.allSettled(requests)
    const available = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    if (!available.length) return
    const next: HexReferences = Object.assign({}, previous, ...available)
    await atomicWrite(
      join(this._options.cacheDir, 'champion-' + championId + '.json'),
      JSON.stringify(next)
    )
    this._references.set(championId, next)
  }

  private async _download(url: string, headers: Record<string, string> = {}) {
    const response = await (this._options.request ?? fetch)(url, {
      headers,
      signal: AbortSignal.timeout(12_000)
    })
    if (!response.ok || !response.body) throw new Error('数据请求失败：HTTP ' + response.status)
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        length += chunk.value.length
        if (length > maxFileSize) {
          await reader.cancel()
          throw new Error('统计资源超出大小限制')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
    return Buffer.concat(chunks, length)
  }
}
