import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

import reader from './page-reader.js?raw'

const read = (hostname: string, document: unknown) =>
  runInNewContext(reader, { document, location: { hostname } })

describe('TFT public page reader', () => {
  it('extracts the displayed S19 OP.GG stats with the source pick-rate units', () => {
    const link = { href: 'https://op.gg/zh-cn/tft/meta-trends/comps?deckId=abc' }
    const card = {
      innerText:
        '编舞师 阿狸/拉露恩\n快速升级 8标准\n阿狸\n拉露恩\n平均名次\n3.80\n挑选率\n0.10\n胜率\n17.73%\n前四率\n63.81%',
      querySelectorAll: (selector: string) => (selector === 'h2' ? [heading] : [])
    }
    const heading = {
      textContent: '编舞师 阿狸/拉露恩',
      innerText: '编舞师 阿狸/拉露恩',
      parentElement: card,
      closest: () => null,
      querySelector: () => link
    }
    const document = {
      querySelector: () => ({ textContent: 'TFT第19赛季强势阵容与出装（19.1版本）' }),
      querySelectorAll: () => [heading]
    }
    expect(read('op.gg', document)).toEqual({
      patch: '19.1',
      comps: [
        {
          name: heading.textContent,
          units: ['阿狸', '拉露恩'],
          avg: 3.8,
          win: 17.73,
          top4: 63.81,
          pick: 0.1,
          plan: '快速升级 8标准',
          url: link.href
        }
      ]
    })
    expect(
      read('op.gg', { ...document, querySelector: () => ({ textContent: '第20赛季' }) })
    ).toBeNull()
  })

  it('preserves repeated items and rejects missing or out-of-season build text', () => {
    const intro = 'Stats on how Vayne performs in the current TFT Set 19 meta.'
    const body =
      "We recommend Guinsoo's Rageblade, Guinsoo's Rageblade, and Kraken's Fury as the best build for Vayne in TFT."
    const lookup = (innerText: string) => read('www.metatft.com', { body: { innerText } })
    expect(lookup(intro + ' ' + body)).toEqual({
      name: 'Vayne',
      items: ["Guinsoo's Rageblade", "Guinsoo's Rageblade", "Kraken's Fury"]
    })
    expect(lookup(intro.replace('19', '18') + ' ' + body)).toBeNull()
    expect(lookup(intro)).toBeNull()
  })
})
