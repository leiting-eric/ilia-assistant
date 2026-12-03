import type {
  HexOverlayAction,
  HexOverlayState,
  HexShortcutKeys
} from '@shared/hex-assistant/overlay'
import { highestCandidateId } from '@shared/hex-assistant/stats'
import { BrowserWindow, type Rectangle, app, globalShortcut, screen } from 'electron'
import { join } from 'node:path'

import { GameShortcutMonitor } from './game-shortcut-monitor'
import { overlayBounds } from './overlay-placement'
import { OverlayShortcuts } from './overlay-shortcuts'
import type { HexStatsLoader } from './stats-loader'
import { HexVisionController, type HexVisionFrame } from './vision-controller'

// Allow one empty foreground scan while a player rerolls the choices.
const PANEL_ABSENCE_GRACE_MS = 1200

export class HexOverlayWindowController {
  private _window: BrowserWindow | null = null
  private readonly _vision = new HexVisionController()
  private _game: number | null = null
  private _hero = 157
  private _patch: string | null = null
  private _rule: 'normal' | 'first-prismatic' = 'normal'
  private _history = false
  private _manual = true
  private _locked = false
  private _visibility: 'auto' | 'hidden' | 'shown' = 'auto'
  private _collapseTimer: ReturnType<typeof setTimeout> | null = null
  private _moved = false
  private _height = 330
  private _bounds: Rectangle | null = null
  private _frame: HexVisionFrame = { slots: [], bounds: null, status: 'waiting' }
  private _slots: (number | null)[] = [null, null, null]
  private readonly _monitor = new GameShortcutMonitor()
  private readonly _shortcuts = new OverlayShortcuts(
    process.argv.includes('--hex-smoke-offline')
      ? { register: () => false, unregister: () => {} }
      : globalShortcut,
    (target) => (target === 'hide' ? this._toggleHidden() : this._setLocked(!this._locked))
  )
  private _savedShortcuts: unknown = null
  private _shortcutSave = Promise.resolve()
  private _disposed = false

  constructor(
    private readonly _stats: HexStatsLoader,
    private readonly _warn: (message: string) => void,
    private readonly _saveShortcuts: (keys: HexShortcutKeys) => Promise<void>
  ) {}

  restoreShortcuts(keys: unknown) {
    this._savedShortcuts = keys
  }

  private _monitorGameKeys() {
    if (this._window && this._game !== null) {
      this._monitor.start(this._window.getNativeWindowHandle(), this._shortcuts, (message) => {
        this._shortcuts.message = message
        this._warn(message)
        this.publish()
      })
    }
  }

  get webContents() {
    return this._window?.webContents
  }

  state(): HexOverlayState {
    const preview = this._game === null
    const options = {
      patch: this._patch,
      rule: this._rule,
      includeHistorical: this._history || preview
    }
    if (preview) options.patch = this._stats.view(this._hero, options).patch
    const view = this._stats.view(this._hero, options)
    const slots = this._manual
      ? this._slots
      : this._collapseTimer
        ? this._frame.slots.map(() => null)
        : this._frame.slots
    return {
      preview,
      hero: this._hero,
      patch: this._patch,
      rule: this._rule,
      historical: this._history,
      manual: this._manual,
      locked: this._locked,
      shortcuts: { ...this._shortcuts.registered },
      shortcutKeys: { ...this._shortcuts.keys },
      shortcutMessage: this._shortcuts.message,
      visionStatus: this._collapseTimer ? 'waiting' : this._frame.status,
      visionMessage: this._frame.message ?? '',
      slots,
      view,
      best: highestCandidateId(view, slots),
      champions: this._stats.champions(),
      catalog: this._stats.catalog()
    }
  }

  publish() {
    const web = this.webContents
    if (web && !web.isDestroyed() && !web.isLoadingMainFrame())
      web.send('hex-overlay:changed', this.state())
  }

  private _references() {
    if (!this._hero) return
    void this._stats
      .refreshChampion(this._hero)
      .then(() => this.publish())
      .catch(() => this._warn('英雄评级更新失败，已保留缓存'))
  }

  setPatch(patch: string | null) {
    this._patch = patch
    this.publish()
  }

  setGame(game: number | null, champion: number) {
    if (this._game === game) {
      if (game !== null && champion > 0 && this._hero !== champion) {
        this._hero = champion
        this._references()
        this.publish()
      }
      return
    }
    this._vision.stop()
    this._cancelCollapse()
    this._monitor.stop()
    this._shortcuts.resetGameKeys()
    this._game = game
    this._frame = { slots: [], bounds: null, status: 'waiting' }
    this._slots = [null, null, null]
    this._bounds = null
    this._moved = false
    this._history = false
    this._manual = game === null
    this._locked = game !== null
    this._visibility = 'auto'
    if (game === null) {
      this._window?.close()
      return
    }
    this._hero = champion
    this._rule = 'normal'
    this._open()
    this._syncVisibility()
    this._monitorGameKeys()
    this._window?.setContentProtection(true)
    this._window?.setIgnoreMouseEvents(this._locked)
    this._references()
    this._vision.start(this._stats.catalog(), (frame) => {
      if (this._game !== game || this._disposed) return
      if (
        frame.status === 'waiting' &&
        frame.bounds &&
        !frame.slots.length &&
        this._frame.slots.length
      ) {
        if (this._collapseTimer === null) {
          this._collapseTimer = setTimeout(() => {
            this._collapseTimer = null
            this._applyFrame(frame)
          }, PANEL_ABSENCE_GRACE_MS)
          this.publish()
        }
        return
      }
      const interrupted = this._collapseTimer !== null
      this._cancelCollapse()
      this._applyFrame(frame, interrupted)
    })
    this.publish()
  }

  private _cancelCollapse() {
    if (this._collapseTimer !== null) clearTimeout(this._collapseTimer)
    this._collapseTimer = null
  }

  private _applyFrame(frame: HexVisionFrame, interrupted = false) {
    if (frame.bounds && JSON.stringify(frame.bounds) !== JSON.stringify(this._bounds)) {
      this._bounds = frame.bounds
      if (!this._moved) this._position()
    }
    const previous = this._frame.slots
    const layoutChanged = frame.slots.length !== previous.length
    if (this._manual && previous.length) {
      if (this._locked && frame.status === 'waiting' && !frame.slots.length) {
        this._manual = false
        this._slots = [null, null, null]
      } else if (frame.slots.length) {
        this._slots = frame.slots.map((id, index) =>
          id !== previous[index] || layoutChanged ? id : (this._slots[index] ?? id)
        )
      }
    }
    const changed =
      interrupted ||
      frame.status !== this._frame.status ||
      frame.message !== this._frame.message ||
      String(frame.slots) !== String(previous) ||
      layoutChanged
    this._frame = frame
    if (frame.slots.length && this._visibility === 'shown') this._visibility = 'auto'
    if (layoutChanged && !this._moved && !this._manual) this._position()
    this._syncVisibility()
    if (changed) this.publish()
  }

  private _shouldShow() {
    if (this._visibility !== 'auto') return this._visibility === 'shown'
    return this._game === null || !this._locked || this._manual || this._frame.slots.length > 0
  }

  private _syncVisibility() {
    const win = this._window
    const show = this._shouldShow()
    if (!win || win.isVisible() === show) return
    if (show) win.showInactive()
    else win.hide()
  }

  show() {
    this._visibility = 'auto'
    this._locked = false
    this._open()
    this._window?.setIgnoreMouseEvents(false)
    this._window?.show()
    this._references()
    this.publish()
  }

  private _open() {
    if (this._window || this._disposed) return
    const win = new BrowserWindow({
      width: 790,
      height: this._height,
      show: false,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      resizable: false,
      hasShadow: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: join(__dirname, '../preload/hex-overlay.js')
      }
    })
    this._window = win
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setContentProtection(this._game !== null)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.on('will-move', () => {
      this._moved = true
    })
    win.on('closed', () => {
      if (this._window !== win) return
      this._window = null
      this._monitor.stop()
      this._shortcuts.close()
    })
    this._shortcuts.open(this._savedShortcuts)
    this._position()
    win.once('ready-to-show', () => {
      if (this._window === win) this._syncVisibility()
    })
    const dev = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    const task = dev
      ? win.loadURL(dev + '/hex-overlay.html')
      : win.loadFile(join(__dirname, '../renderer/hex-overlay.html'))
    void task.catch(() => this._warn('无法打开海克斯浮窗'))
  }

  private _position() {
    const win = this._window
    if (!win) return
    const area =
      this._bounds && process.platform === 'win32'
        ? screen.screenToDipRect(null, this._bounds)
        : screen.getPrimaryDisplay().workArea
    const count = (this._manual ? this._slots : this._frame.slots).length || 3
    win.setBounds(overlayBounds(area, count, this._height, this._game === null))
  }

  private _setLocked(lock: boolean) {
    this._locked = lock
    this._window?.setIgnoreMouseEvents(this._locked)
    if (!this._locked) {
      this._visibility = 'auto'
      this._window?.show()
    } else {
      if (this._visibility === 'shown') this._visibility = 'auto'
      this._syncVisibility()
    }
    this.publish()
  }

  private _toggleHidden() {
    if (this._shouldShow()) {
      this._visibility = 'hidden'
    } else {
      this._visibility = 'auto'
      if (!this._shouldShow()) this._visibility = 'shown'
    }
    this._syncVisibility()
  }

  async act(c: HexOverlayAction): Promise<void> {
    switch (c.type) {
      case 'shortcut': {
        if (!this._shortcuts.change(c.target, c.key)) break
        const keys = { ...this._shortcuts.keys }
        this._savedShortcuts = keys
        this._monitorGameKeys()
        this.publish()
        this._shortcutSave = this._shortcutSave
          .then(() => this._saveShortcuts(keys))
          .catch(() => {
            if (this._savedShortcuts === keys) {
              this._shortcuts.message = '快捷键已生效，但未能保存。请再次选择以重试。'
              this.publish()
            }
          })
        return this._shortcutSave
      }
      case 'hero':
        if (!this._stats.champions().some((h) => h.id === c.id)) return
        this._hero = c.id
        this._references()
        break
      case 'slot':
        if (
          !this._manual ||
          !Number.isInteger(c.index) ||
          c.index < 0 ||
          c.index >= this._slots.length
        )
          return
        if (c.id !== null && !this._stats.catalog().some((a) => a.id === c.id)) return
        this._slots[c.index] = c.id
        break
      case 'manual':
        this._manual = !this._manual || this._game === null
        if (this._manual && this._frame.slots.length) this._slots = [...this._frame.slots]
        if (!this._moved) this._position()
        this._syncVisibility()
        break
      case 'slotCount':
        if (this._manual && (c.count === 3 || c.count === 4)) {
          this._slots = Array.from({ length: c.count }, (_, i) => this._slots[i] ?? null)
          if (!this._moved) this._position()
        }
        break
      case 'rule':
        if (c.rule === 'normal' || c.rule === 'first-prismatic') this._rule = c.rule
        break
      case 'history':
        this._history = !this._history
        break
      case 'hide':
        this._toggleHidden()
        return
      case 'lock':
        this._setLocked(!this._locked)
        return
      case 'resetPosition':
        this._moved = false
        this._position()
        return
      case 'height': {
        if (!Number.isFinite(c.pixels)) return
        const height = Math.max(66, Math.min(540, Math.ceil(c.pixels)))
        if (this._height === height || !this._window) return
        this._height = height
        if (this._moved) this._window.setSize(this._window.getSize()[0], height)
        else this._position()
        return
      }
    }
    this.publish()
  }

  dispose() {
    this._disposed = true
    this._cancelCollapse()
    this._monitor.stop()
    this._shortcuts.close()
    this._vision.stop()
    this._window?.destroy()
  }
}
