import type { Qq101Page } from '@secondary-window/shards/champion-data/qq101/types'
import { opggAugmentGrade } from '@shared/hex-assistant/stats'
import type { OpggChampionPage } from '@shared/types/champion-data/opgg'

type Reading =
  | { status: 'loading' | 'empty' | 'error' | 'disabled' }
  | {
      status: 'ready'
      rows: { id: number; values: (string | number | null)[] }[]
      date?: string
      region?: string
      version?: string | null
    }

export function opggAugmentReading(
  page: OpggChampionPage | null,
  championId: number,
  enabled: boolean
): Reading {
  if (!enabled) return { status: 'disabled' }
  if (page?.query.championId !== championId || page.query.mode !== 'aram_mayhem') {
    return { status: 'loading' }
  }
  if (page.status === 'error') return { status: 'error' }
  if (page.status !== 'ready' || page.stale) return { status: 'loading' }

  const details = page.champion
  const augments =
    details?.kind === 'aram_mayhem' && details.summary.championId === championId
      ? details.kiwiAugmentGroups.find((group) => group.rarity === 'all')?.augments
      : null
  if (!augments?.length) return { status: 'empty' }
  return {
    status: 'ready',
    region: page.query.region,
    version: page.version,
    rows: augments.map((augment) => ({
      id: augment.augmentId,
      values: [
        opggAugmentGrade(augment.tier),
        Number.isFinite(augment.performance) ? augment.performance : null,
        Number.isFinite(augment.popular) ? augment.popular : null
      ]
    }))
  }
}

export function qq101AugmentReading(
  page: Qq101Page | null,
  championId: number,
  enabled: boolean
): Reading {
  if (!enabled) return { status: 'disabled' }
  if (page?.championId !== championId) return { status: 'loading' }
  if (page.modeChange.status === 'error') return { status: 'error' }
  const view = page.view
  if (view?.mode !== 'aram_mayhem' || view.championId !== championId) return { status: 'loading' }
  const section = view.recommendations
  if (section.status === 'error' || section.status === 'empty') return { status: section.status }
  if (section.status !== 'ready') return { status: 'loading' }

  const rows = section.data.augments
    .filter((item) => item.championId === championId && item.quality === null)
    .sort((a, b) => a.rank - b.rank)
    .map((item) => ({
      id: item.augmentId,
      values: [
        item.grade || null,
        item.pickRate == null ? null : (item.pickRate * 100).toFixed(2) + '%'
      ]
    }))
  return rows.length
    ? {
        status: 'ready',
        rows,
        date: section.data.date.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
      }
    : { status: 'empty' }
}
