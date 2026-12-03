import { describe, expect, it } from 'vitest'

import { createSlotMatcher } from './vision-match'

describe('visible augment title matching', () => {
  const match = createSlotMatcher([
    { id: 1, name: '弹球' },
    { id: 2, name: '升级：贪欲九头蛇' },
    { id: 3, name: '升级：死亡之舞' },
    { id: 4, name: '黎明使者的坚决' },
    { id: 5, name: '机械核心' },
    { id: 6, name: '机械之心' },
    { id: 1311, name: '溢流' }
  ])

  it('preserves every physical slot, including unreadable titles after a reroll', () => {
    expect(['弹球', '', '升级贪欲九头蛇', '升级 死亡之舞'].map((s) => match([s]))).toEqual([
      1,
      null,
      2,
      3
    ])
    expect(['弹球', '你将获得额外属性', '明使者的坚决', ''].map((s) => match([s]))).toEqual([
      1,
      null,
      4,
      null
    ])
  })

  it('does not guess between similar titles or repair a short ambiguous OCR result', () => {
    expect(match(['机械中心'])).toBeNull()
    expect(match(['禅球'])).toBeNull()
    expect(match(['机械核心'])).toBe(5)
  })

  it('recovers a short title from a clearer crop, requiring exact and consistent evidence', () => {
    expect(match(['', '禅球'], '弹球')).toBe(1)
    expect(match(['益流'], '溢 流')).toBe(1311)
    expect(match(['益流'], '溢')).toBeNull()
    expect(match(['弹球'], '溢流')).toBeNull()
    expect(match(['明使者的坚决'], '溢流')).toBe(1311)
    expect(match([''], '机械核')).toBeNull()
    expect(
      createSlotMatcher([
        { id: 1, name: '溢流' },
        { id: 2, name: '溢流' }
      ])(['溢流'])
    ).toBeNull()
  })
})
