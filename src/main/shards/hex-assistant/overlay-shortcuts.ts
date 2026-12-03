import {
  HEX_SHORTCUT_KEYS,
  type HexShortcutKey,
  type HexShortcutKeys,
  type HexShortcutTarget
} from '@shared/hex-assistant/overlay'

interface ShortcutRegistry {
  register(key: string, fn: () => void): boolean
  unregister(key: string): void
}

const defaults: HexShortcutKeys = { hide: 'Ctrl+Shift+F9', edit: 'Ctrl+Shift+F10' }
const targets = ['hide', 'edit'] as const

function isShortcut(value: unknown): value is HexShortcutKey {
  return HEX_SHORTCUT_KEYS.some((key) => key === value)
}

export class OverlayShortcuts {
  keys = { ...defaults }
  registered = { hide: false, edit: false }
  message = ''
  private _held = { hide: false, edit: false }
  private _systemAt = { hide: -Infinity, edit: -Infinity }
  private _awaitingSystemUntil = { hide: -Infinity, edit: -Infinity }

  constructor(
    private readonly _registry: ShortcutRegistry,
    private readonly _run: (target: HexShortcutTarget) => void
  ) {}

  open(saved: unknown) {
    this.close()
    this.keys = { ...defaults }
    if (
      saved &&
      typeof saved === 'object' &&
      'hide' in saved &&
      'edit' in saved &&
      isShortcut(saved.hide) &&
      isShortcut(saved.edit) &&
      saved.hide !== saved.edit
    ) {
      this.keys = { hide: saved.hide, edit: saved.edit }
    }
    for (const target of targets) {
      this.registered[target] = this._register(target, this.keys[target])
    }
    this.message = targets
      .filter((target) => !this.registered[target])
      .map((target) => this._unavailable(this.keys[target]))
      .join(' ')
  }

  private _register(target: HexShortcutTarget, key: HexShortcutKey) {
    return this._registry.register(key, () => {
      if (!this.registered[target] || this.keys[target] !== key) return
      const now = performance.now()
      if (this._held[target] || now <= this._awaitingSystemUntil[target]) {
        this._awaitingSystemUntil[target] = -Infinity
        return
      }
      this._systemAt[target] = now
      this._run(target)
    })
  }

  private _unavailable(key: string) {
    return `${key} 无法向系统注册，请更换组合键。`
  }

  change(target: HexShortcutTarget, key: string) {
    if (!targets.includes(target) || !isShortcut(key)) return false
    if (this.keys[target === 'edit' ? 'hide' : 'edit'] === key) {
      this.message = '显示和编辑需要不同的快捷键。'
      return false
    }
    if (key !== this.keys[target] || !this.registered[target]) {
      if (!this._register(target, key)) {
        this.message = this._unavailable(key)
        return false
      }
      if (this.registered[target]) this._registry.unregister(this.keys[target])
      this.keys[target] = key
      this.registered[target] = true
      this._held[target] = false
      this._systemAt[target] = -Infinity
      this._awaitingSystemUntil[target] = -Infinity
    }
    this.message = ''
    return true
  }

  gameKey(target: HexShortcutTarget, down: boolean) {
    if (!this.registered[target] || this._held[target] === down) return
    this._held[target] = down
    if (!down) {
      this._systemAt[target] = -Infinity
      return
    }
    // WM_HOTKEY and the foreground sampler can report the same press in either order.
    const now = performance.now()
    if (now - this._systemAt[target] > 180) {
      this._awaitingSystemUntil[target] = now + 180
      this._run(target)
    }
  }

  resetGameKeys() {
    for (const target of targets) {
      this._held[target] = false
      this._systemAt[target] = -Infinity
      this._awaitingSystemUntil[target] = -Infinity
    }
  }

  close() {
    for (const target of targets) {
      if (this.registered[target]) this._registry.unregister(this.keys[target])
      this.registered[target] = false
    }
    this.resetGameKeys()
  }
}
