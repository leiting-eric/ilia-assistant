export interface HexSnapshot {
  seq: number
  patch: string
  rule: string
  date: string
  builds: string[]
  heroes: Record<string, { name: string; games: number }>
  augments: Record<string, { name: string; rarity: string }>
  counts: Record<string, Record<string, { wins: number; games: number; low_sample: boolean }>>
  excluded: number[]
  provisional: number[]
}

export interface HexReferences {
  tencent?: {
    date: string
    rows: Record<string, { grade: string | null; pickRate: number | null; rank: number }>
  }
  opgg?: {
    fetchedAt: string
    tiers: Record<string, number>
    metrics?: Record<string, { performance: number | null; popular: number | null }>
  }
}

export interface HexStatRow {
  id: number
  name: string
  rarity: string | null
  winRate: number | null
  games: number | null
  wins: number | null
  lowSample: boolean
  pickRate: number | null
  grade: string | null
  tencentDate: string | null
  opggTier: number | null
  opggPerformance: number | null
  opggPopular: number | null
  ranked: boolean
}

const opggGrades = ['S', 'A', 'B', 'C', 'D', 'E', 'F'] as const

export function opggAugmentGrade(tier: number | null | undefined) {
  return tier == null ? null : (opggGrades[tier] ?? null)
}

export type AramHexRule = 'normal' | 'first-prismatic'

export interface AramHexChampionStats {
  championId: number
  rule: AramHexRule
  gamePatch: string | null
  patch: string
  date: string
  status: 'current' | 'offline' | 'unknown' | 'mismatch' | 'unavailable'
  rows: Pick<HexStatRow, 'id' | 'name' | 'rarity' | 'wins' | 'games' | 'winRate' | 'lowSample'>[]
}

export interface HexStatsView {
  rows: HexStatRow[]
  patch: string
  rule: string
  date: string
  seq: number
  builds: string[]
  applicable: boolean
  opggFetchedAt: string | null
}

export interface HexStatsOptions {
  /** Client version, e.g. 16.23 or 16.23.840.6595. Unknown versions require manual browsing. */
  patch: string | null
  rule: string
  includeHistorical?: boolean
}

/** Riot release metadata may append the build branch to the dotted executable version. */
export function gamePatch(version: unknown): string | null {
  if (typeof version !== 'string') return null
  const match = /^([1-9]\d*)\.(\d+)(?:\.\d+)*(?:\+branch\.releases-\1-\2(?:\.[a-z0-9-]+)*)?$/i.exec(
    version.trim()
  )
  return match ? `${match[1]}.${match[2]}` : null
}

export function buildHexStatsView(
  snapshot: HexSnapshot | undefined,
  championId: number,
  options: HexStatsOptions,
  references: HexReferences = {},
  catalog: HexSnapshot['augments'] = {}
): HexStatsView {
  const patch = gamePatch(options.patch)
  const sameRule = snapshot !== undefined && snapshot.rule === options.rule
  const applicable = sameRule && patch === snapshot.patch
  const visibleCounts = sameRule && (applicable || options.includeHistorical)
  const counts = (visibleCounts && snapshot.counts[championId]) || {}
  const unusable = new Set([...(snapshot?.excluded ?? []), ...(snapshot?.provisional ?? [])])
  const tencent = references.tencent
  // Upstream ratings have no rule-specific bucket. Avoid implying event-mode applicability.
  const showRatings = options.rule === 'normal'
  const opgg = showRatings ? references.opgg : undefined
  const ratingRows = (showRatings && tencent?.rows) || {}
  const tiers = opgg?.tiers ?? {}
  const metrics = opgg?.metrics ?? {}
  const ids = new Set([
    ...Object.keys(counts),
    ...Object.keys(ratingRows),
    ...Object.keys(tiers),
    ...Object.keys(metrics)
  ])
  const rows: HexStatRow[] = []

  for (const key of ids) {
    const id = Number(key)
    const count = unusable.has(id) ? undefined : counts[key]
    const stats = count && count.games > 0 ? count : undefined
    const rating = ratingRows[key]
    const augment = catalog[key] ?? snapshot?.augments[key]
    rows.push({
      id,
      name: augment?.name || '#' + id,
      rarity: augment?.rarity ?? null,
      winRate: stats ? stats.wins / stats.games : null,
      games: stats?.games ?? null,
      wins: stats?.wins ?? null,
      lowSample: stats?.low_sample ?? false,
      pickRate: rating?.pickRate ?? null,
      grade: rating?.grade ?? null,
      tencentDate: rating && tencent ? tencent.date : null,
      opggTier: tiers[key] ?? null,
      opggPerformance: metrics[key]?.performance ?? null,
      opggPopular: metrics[key]?.popular ?? null,
      ranked: applicable && stats !== undefined && !stats.low_sample
    })
  }

  const group = (row: HexStatRow) => (row.winRate === null ? 2 : row.lowSample ? 1 : 0)
  rows.sort(
    (a, b) =>
      group(a) - group(b) ||
      (b.winRate ?? 0) - (a.winRate ?? 0) ||
      (ratingRows[a.id]?.rank ?? Infinity) - (ratingRows[b.id]?.rank ?? Infinity) ||
      (a.opggTier ?? Infinity) - (b.opggTier ?? Infinity) ||
      a.id - b.id
  )

  return {
    rows,
    applicable,
    patch: snapshot?.patch ?? '',
    rule: snapshot?.rule ?? options.rule,
    date: snapshot?.date ?? '',
    seq: snapshot?.seq ?? 0,
    builds: snapshot?.builds ?? [],
    opggFetchedAt: opgg?.fetchedAt ?? null
  }
}

/** Called on the original screen slots, including unread slots. Equal maxima have no single winner. */
export function highestCandidateId(view: HexStatsView, slots: ReadonlyArray<number | null>) {
  if (!view.applicable || slots.length < 2 || new Set(slots).size !== slots.length) return null

  const rows = new Map(view.rows.map((row) => [row.id, row]))
  let highest: HexStatRow | undefined
  let tied = false

  for (const id of slots) {
    const row = id === null ? undefined : rows.get(id)
    if (!row?.ranked || row.winRate === null) return null

    if (!highest || row.winRate > highest.winRate!) {
      highest = row
      tied = false
    } else if (row.winRate === highest.winRate) {
      tied = true
    }
  }

  return !tied && highest ? highest.id : null
}
