import { z } from 'zod'

import reference from './set19.json'

export const TFT_BOARD_URL = 'https://op.gg/zh-cn/tft/meta-trends/comps'
export const TFT_AUGMENT_URL = 'https://op.gg/zh-cn/tft/game-guide/augments'

const percent = z.number().min(0).max(100)
const sourceDate = z.union([z.iso.date(), z.iso.datetime()])
const compSchema = z.object({
  name: z.string().min(1).max(120),
  units: z.array(z.string().min(1).max(60)).min(1).max(24),
  plan: z.string().max(100),
  avg: z.number().min(1).max(8),
  top4: percent,
  win: percent,
  pick: z.number().min(0).nullable(),
  url: z.string().refine((value) => {
    try {
      const u = new URL(value)
      return u.origin + u.pathname === TFT_BOARD_URL
    } catch {
      return false
    }
  })
})

export const tftBoardSchema = z.object({
  date: sourceDate,
  patch: z.string().regex(/^19\.\d+[a-z]?$/i),
  comps: z.array(compSchema).min(1).max(250)
})

export const tftBuildSchema = z.object({
  date: sourceDate,
  items: z.array(z.string().min(1).max(80)).length(3)
})

export type TftBoard = z.infer<typeof tftBoardSchema>
export type TftComp = z.infer<typeof compSchema>
export type TftBuild = z.infer<typeof tftBuildSchema>
export const bundledBoard = tftBoardSchema.parse(reference)
export const tftUnits: Record<
  string,
  { id: string; name: string; items: string[]; guide?: boolean }
> = reference.builds

const itemNames: Record<string, string> = {
  "Guinsoo's Rageblade": '鬼索的狂暴之刃',
  "Kraken's Fury": '海妖之怒',
  'Infinity Edge': '无尽之刃',
  'Blue Buff': '蓝霸符',
  'Jeweled Gauntlet': '珠光护手',
  "Rabadon's Deathcap": '灭世者的死亡之帽',
  'Spear of Shojin': '朔极之矛',
  'Last Whisper': '最后的轻语',
  Deathblade: '死亡之刃',
  Bloodthirster: '饮血剑',
  "Sterak's Gage": '斯特拉克的挑战护手',
  "Titan's Resolve": '泰坦的坚决',
  Quicksilver: '水银',
  'Hand Of Justice': '正义之手',
  "Nashor's Tooth": '纳什之牙',
  'Edge of Night': '夜之锋刃',
  "Striker's Flail": '强袭者的链枷',
  Morellonomicon: '莫雷洛秘典',
  'Void Staff': '虚空之杖',
  "Radiant Sterak's Gage": '光明斯特拉克的挑战护手'
}

export function itemLabel(item: string) {
  return itemNames[item] ?? item
}

export function carries(comp: TftComp) {
  const title = comp.name.split(/\s+/).slice(1).join(' ')
  return title
    .split('/')
    .map((s) => s.trim())
    .filter((s) => comp.units.includes(s))
}

export function metaUnitUrl(unit: string) {
  const entry = Object.hasOwn(tftUnits, unit) ? tftUnits[unit] : undefined
  return entry ? 'https://www.metatft.com/units/' + entry.id + '?set=TFTSet19' : null
}

// These are effect matches against the published S19 augment catalogue, not placement estimates.
const emblems = new Set([
  '编舞师',
  '海之歌',
  '舞者',
  '古典乐',
  '大触打击乐',
  '爵士乐',
  '法师',
  '五杀乐队',
  '离子火花',
  '摇滚恶魔',
  '非主流',
  'K/DA',
  '迅击鼓手',
  '真实伤害',
  '心之钢'
])

export function matchingAugments(comp: TftComp) {
  const trait = comp.name.split(/\s+/)[0]
  const matches: { name: string; reason: string }[] = []
  if (emblems.has(trait)) {
    matches.push(
      { name: trait + '之环', reason: '提供对应纹章，可补足' + trait + '羁绊。' },
      { name: trait + '之冕', reason: '提供对应纹章及成装，适合继续提升' + trait + '档位。' }
    )
  }
  if (trait === '编舞师')
    matches.unshift({ name: '舞蹈派对', reason: '编舞师登场越多，获胜后获得金币的机会越高。' })
  if (trait === '高能流行')
    matches.unshift({ name: '刷新.exe', reason: '累积热度可获得额外刷新，适合继续追星。' })
  if (comp.plan.includes('追三星'))
    matches.push({ name: '等待得值', reason: '首次合成三星后可持续获得该弈子的复制体。' })
  if (trait === '花式射手' && carries(comp).includes('薇恩'))
    matches.push({
      name: '玻璃大炮',
      reason: '以后排起始生命值换取伤害增幅，适合保护薇恩输出的站位。'
    })
  return matches
}

export function isTftQueue(mode?: string | null, queueId?: number | null, mapMode?: string | null) {
  return (
    /^TFT(?:_|$)/i.test(mode ?? '') ||
    /^TFT(?:_|$)/i.test(mapMode ?? '') ||
    [1090, 1100, 1110, 1130, 1150, 1160].includes(queueId ?? 0)
  )
}
