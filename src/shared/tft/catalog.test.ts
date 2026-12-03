import { describe, expect, it } from 'vitest'

import {
  bundledBoard,
  carries,
  isTftQueue,
  matchingAugments,
  metaUnitUrl,
  tftBoardSchema,
  tftBuildSchema
} from './catalog'

describe('S19 manual composition references', () => {
  it('only links to known sources and keeps dual carries separate', () => {
    const comp = bundledBoard.comps.find((row) => row.name === '编舞师 阿狸/拉露恩')!
    expect(carries(comp)).toEqual(['阿狸', '拉露恩'])
    expect(metaUnitUrl('阿狸')).toContain('/19_Ahri?set=TFTSet19')
    expect(metaUnitUrl('__proto__')).toBeNull()
    expect(matchingAugments(comp).map((aug) => aug.name)).toContain('舞蹈派对')
    expect(matchingAugments({ ...comp, name: '海之歌 塔莉垭' }).map((a) => a.name)).not.toContain(
      '舞蹈派对'
    )
  })

  it('rejects old seasons, unsafe source links, out-of-range percentages and incomplete builds', () => {
    const row = bundledBoard.comps[0]
    expect(tftBoardSchema.safeParse({ ...bundledBoard, patch: '18.7' }).success).toBe(false)
    for (const variant of [{ win: 133 }, { url: 'https://example.com' }, { units: [] }]) {
      expect(
        tftBoardSchema.safeParse({ ...bundledBoard, comps: [{ ...row, ...variant }] }).success
      ).toBe(false)
    }
    expect(tftBuildSchema.safeParse({ date: bundledBoard.date, items: ['A'] }).success).toBe(false)
  })

  it('distinguishes TFT, ARAM Mayhem, and disconnected sessions', () => {
    expect(isTftQueue('TFT')).toBe(true)
    expect(isTftQueue(undefined, 1100)).toBe(true)
    expect(isTftQueue('KIWI', 2400)).toBe(false)
    expect(isTftQueue()).toBe(false)
  })
})
