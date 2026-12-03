import type { HexStatsView } from './stats'

export const HEX_SHORTCUT_KEYS = [
  'Ctrl+Shift+F9',
  'Ctrl+Shift+F10',
  'Ctrl+Shift+F7',
  'Ctrl+Shift+F8',
  'Ctrl+Shift+F11',
  'Alt+Shift+H',
  'Alt+Shift+E'
] as const

export type HexShortcutTarget = 'hide' | 'edit'
export type HexShortcutKey = (typeof HEX_SHORTCUT_KEYS)[number]
export type HexShortcutKeys = Record<HexShortcutTarget, HexShortcutKey>

export interface HexChoice {
  id: number
  name: string
}

export type HexOverlayAction =
  | { type: 'hero'; id: number }
  | { type: 'slot'; index: number; id: number | null }
  | { type: 'slotCount'; count: 3 | 4 }
  | { type: 'rule'; rule: 'normal' | 'first-prismatic' }
  | { type: 'manual' | 'history' | 'lock' | 'hide' | 'resetPosition' }
  | { type: 'height'; pixels: number }
  | { type: 'shortcut'; target: HexShortcutTarget; key: string }

export interface HexOverlayState {
  preview: boolean
  hero: number
  patch: string | null
  rule: string
  historical: boolean
  manual: boolean
  locked: boolean
  shortcuts: { hide: boolean; edit: boolean }
  shortcutKeys: HexShortcutKeys
  shortcutMessage: string
  visionStatus: string
  visionMessage: string
  slots: (number | null)[]
  view: HexStatsView
  best: number | null
  champions: HexChoice[]
  catalog: HexChoice[]
}

export interface HexOverlayBridge {
  read(): Promise<HexOverlayState>
  act(command: HexOverlayAction): Promise<void>
  subscribe(fn: (state: HexOverlayState) => void): () => void
}
