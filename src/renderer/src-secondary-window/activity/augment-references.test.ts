import type { Qq101Page } from '@secondary-window/shards/champion-data/qq101/types'
import type { OpggChampionPage } from '@shared/types/champion-data/opgg'
import { expect, it } from 'vitest'

import { opggAugmentReading, qq101AugmentReading } from './augment-references'

const opgg = {
  status: 'ready',
  query: { mode: 'aram_mayhem', championId: 245, region: 'global' },
  version: '16.23',
  champion: {
    kind: 'aram_mayhem',
    summary: { championId: 245 },
    kiwiAugmentGroups: [
      { rarity: 'all', augments: [{ augmentId: 37, tier: 0, performance: 92, popular: 0 }] },
      { rarity: 'kGold', augments: [{ augmentId: 37, tier: 0, performance: 92, popular: 0 }] }
    ]
  }
} as unknown as OpggChampionPage

const qq101 = {
  championId: 245,
  modeChange: { status: 'idle' },
  view: {
    mode: 'aram_mayhem',
    championId: 245,
    recommendations: {
      status: 'ready',
      data: {
        date: '20261202',
        augments: [
          { championId: 245, augmentId: 42, quality: null, rank: 4, grade: 'B', pickRate: null },
          { championId: 245, augmentId: 37, quality: null, rank: 1, grade: 'S', pickRate: 0 },
          { championId: 245, augmentId: 42, quality: '1', rank: 1, grade: 'S', pickRate: 0.4 },
          { championId: 1, augmentId: 55, quality: null, rank: 1, grade: 'S', pickRate: 0.5 }
        ]
      }
    }
  }
} as unknown as Qq101Page

it('lists advanced OP.GG metrics for each augment exactly once and retains a genuine zero', () => {
  expect(opggAugmentReading(opgg, 245, true)).toEqual({
    status: 'ready',
    region: 'global',
    version: '16.23',
    rows: [{ id: 37, values: ['S', 92, 0] }]
  })
})

it('lists only hero-specific all-rarity Tencent rankings, with missing and zero pick rates distinct', () => {
  expect(qq101AugmentReading(qq101, 245, true)).toEqual({
    status: 'ready',
    date: '2026-12-02',
    rows: [
      { id: 37, values: ['S', '0.00%'] },
      { id: 42, values: ['B', null] }
    ]
  })
})

it('drops stale rows during swaps, even before the next managed page arrives', () => {
  expect(opggAugmentReading(opgg, 1, true)).toEqual({ status: 'loading' })
  expect(qq101AugmentReading(qq101, 1, true)).toEqual({ status: 'loading' })
  expect(opggAugmentReading({ ...opgg, stale: true }, 245, true)).toEqual({ status: 'loading' })
  expect(qq101AugmentReading({ ...qq101, championId: 1 }, 1, true)).toEqual({ status: 'loading' })
})

it('keeps disabled sources, errors and genuinely empty tables distinguishable', () => {
  expect(opggAugmentReading(opgg, 245, false)).toEqual({ status: 'disabled' })
  expect(qq101AugmentReading(qq101, 245, false)).toEqual({ status: 'disabled' })
  expect(opggAugmentReading({ ...opgg, status: 'error' }, 245, true)).toEqual({ status: 'error' })
  expect(opggAugmentReading({ ...opgg, champion: null }, 245, true)).toEqual({ status: 'empty' })
})
