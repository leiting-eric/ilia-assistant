import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { HexOverlayWindowController } from './overlay-window-controller'
import type { HexStatsLoader } from './stats-loader'
import type { HexVisionFrame } from './vision-controller'

const windowCalls = vi.hoisted(() => ({
  ignoreMouse: vi.fn(),
  show: vi.fn(),
  showInactive: vi.fn(),
  hide: vi.fn(),
  visible: false,
  ready: undefined as (() => void) | undefined,
  frame: undefined as ((frame: HexVisionFrame) => void) | undefined
}))

vi.mock('electron', () => ({
  app: { isPackaged: true },
  globalShortcut: { register: () => false, unregister: vi.fn() },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    screenToDipRect: (_win: unknown, bounds: unknown) => bounds
  },
  BrowserWindow: class {
    webContents = {
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
      isDestroyed: () => false,
      isLoadingMainFrame: () => true
    }
    setAlwaysOnTop = vi.fn()
    setContentProtection = vi.fn()
    getNativeWindowHandle = () => Buffer.alloc(8)
    setBounds = vi.fn()
    setIgnoreMouseEvents = windowCalls.ignoreMouse
    isVisible = () => windowCalls.visible
    hide() {
      windowCalls.visible = false
      windowCalls.hide()
    }
    show() {
      windowCalls.visible = true
      windowCalls.show()
    }
    showInactive() {
      windowCalls.visible = true
      windowCalls.showInactive()
    }
    on = vi.fn()
    once(_event: string, listener: () => void) {
      windowCalls.ready = listener
    }
    loadFile = async () => {}
    destroy = vi.fn()
  }
}))

vi.mock('./vision-controller', () => ({
  HexVisionController: class {
    stop() {}
    start(_catalog: unknown, callback: (frame: HexVisionFrame) => void) {
      windowCalls.frame = callback
    }
  }
}))

vi.mock('./game-shortcut-monitor', () => ({
  GameShortcutMonitor: class {
    start() {}
    stop() {}
  }
}))

const bounds = { x: 0, y: 0, width: 1920, height: 1080 }
const gameplay: HexVisionFrame = { slots: [], bounds, status: 'waiting' }
const cards: HexVisionFrame = { slots: [8, null, 6], bounds, status: 'reading' }
let overlay: HexOverlayWindowController

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  windowCalls.visible = false
  windowCalls.ready = undefined
  windowCalls.frame = undefined
  const stats = {
    catalog: () => [],
    champions: () => [],
    refreshChampion: async () => {},
    view: () => ({ applicable: false, rows: [] })
  }
  overlay = new HexOverlayWindowController(stats as unknown as HexStatsLoader, vi.fn(), vi.fn())
})

afterEach(() => {
  overlay.dispose()
  vi.useRealTimers()
})

it('keeps the game HUD clear until a panel appears, even when no titles are recognized', () => {
  overlay.show()
  expect(windowCalls.visible).toBe(true)
  overlay.setGame(10, 157)
  expect(windowCalls.visible).toBe(false)
  windowCalls.frame!(gameplay)
  windowCalls.ready!()
  expect(windowCalls.visible).toBe(false)
  windowCalls.frame!({ slots: [null, null, null], bounds, status: 'reading' })
  expect(windowCalls.visible).toBe(true)
  windowCalls.frame!({ slots: [], bounds, status: 'unavailable' })
  expect(windowCalls.visible).toBe(false)
  windowCalls.frame!(cards)
  expect(windowCalls.visible).toBe(true)
  windowCalls.frame!({ ...gameplay, bounds: null })
  expect(windowCalls.visible).toBe(false)
})

it('clears old recommendations on a missed frame, collapses after sustained absence and reopens for four choices', () => {
  overlay.setGame(10, 157)
  windowCalls.frame!(cards)
  windowCalls.frame!(gameplay)
  expect(overlay.state().slots).toEqual([null, null, null])
  vi.advanceTimersByTime(850)
  expect(windowCalls.visible).toBe(true)
  windowCalls.frame!(cards)
  expect(overlay.state().slots).toEqual(cards.slots)
  vi.advanceTimersByTime(2000)
  expect(windowCalls.hide).not.toHaveBeenCalled()
  windowCalls.frame!(gameplay)
  vi.advanceTimersByTime(2000)
  expect(windowCalls.visible).toBe(false)
  expect(overlay.state().slots).toEqual([])
  windowCalls.frame!({ ...cards, slots: [12, null, null, 18] })
  expect(windowCalls.visible).toBe(true)
  expect(overlay.state().slots).toHaveLength(4)
})

it('keeps explicit hiding through later detections and lets the visibility shortcut reopen an automatically hidden overlay', async () => {
  overlay.setGame(10, 157)
  await overlay.act({ type: 'hide' })
  windowCalls.frame!(gameplay)
  expect(windowCalls.visible).toBe(true)
  windowCalls.frame!(cards)
  windowCalls.frame!(gameplay)
  vi.advanceTimersByTime(2000)
  expect(windowCalls.visible).toBe(false)
  windowCalls.frame!(cards)
  await overlay.act({ type: 'hide' })
  expect(windowCalls.visible).toBe(false)
  windowCalls.frame!(gameplay)
  vi.advanceTimersByTime(2000)
  windowCalls.frame!(cards)
  expect(windowCalls.visible).toBe(false)
  await overlay.act({ type: 'hide' })
  expect(windowCalls.visible).toBe(true)
})

it('starts click-through when both keys conflict and restores editing from the main window during OCR wait', async () => {
  overlay.setGame(10, 157)
  expect(overlay.state().shortcuts).toEqual({ hide: false, edit: false })
  expect(windowCalls.ignoreMouse).toHaveBeenLastCalledWith(true)
  overlay.show()
  expect(windowCalls.ignoreMouse).toHaveBeenLastCalledWith(false)
  expect(windowCalls.show).toHaveBeenCalledTimes(1)
  windowCalls.frame!({ slots: [], bounds: null, status: 'waiting' })
  expect(windowCalls.visible).toBe(true)
  await overlay.act({ type: 'lock' })
  expect(windowCalls.visible).toBe(false)
  await overlay.act({ type: 'lock' })
  expect(windowCalls.visible).toBe(true)
  await overlay.act({ type: 'manual' })
  await overlay.act({ type: 'lock' })
  windowCalls.frame!({ ...gameplay, status: 'unavailable' })
  expect(windowCalls.visible).toBe(true)
  await overlay.act({ type: 'manual' })
  expect(windowCalls.visible).toBe(false)
})

it('cancels a pending collapse when starting another game', () => {
  overlay.setGame(10, 157)
  windowCalls.frame!(cards)
  windowCalls.frame!(gameplay)
  overlay.setGame(11, 245)
  windowCalls.frame!(cards)
  vi.advanceTimersByTime(2000)
  expect(windowCalls.visible).toBe(true)
  expect(overlay.state().slots).toEqual(cards.slots)
})
