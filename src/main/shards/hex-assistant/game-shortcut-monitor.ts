import type { HexShortcutKey, HexShortcutTarget } from '@shared/hex-assistant/overlay'
import { app } from 'electron'
import { type ChildProcess, spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import type { OverlayShortcuts } from './overlay-shortcuts'

function virtualKey(key: HexShortcutKey) {
  const name = key.split('+').at(-1)!
  return name.startsWith('F') ? 111 + Number(name.slice(1)) : name.charCodeAt(0)
}

export class GameShortcutMonitor {
  private _worker: ChildProcess | null = null

  start(hwnd: Buffer, bindings: OverlayShortcuts, warn: (message: string) => void) {
    this.stop()
    bindings.resetGameKeys()
    if (process.platform !== 'win32' || !(bindings.registered.edit || bindings.registered.hide))
      return
    const root = app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked')
      : app.getAppPath()
    const exe = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    )
    const handle = hwnd.length >= 8 ? hwnd.readBigUInt64LE() : hwnd.readUInt32LE()
    const key = (target: HexShortcutTarget) =>
      String(bindings.registered[target] ? virtualKey(bindings.keys[target]) : 0)
    const worker = spawn(
      exe,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'RemoteSigned',
        '-File',
        join(root, 'resources', 'hex-vision', 'shortcuts.ps1'),
        '-HideKey',
        key('hide'),
        '-EditKey',
        key('edit'),
        '-OverlayHandle',
        String(handle)
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
    )
    this._worker = worker
    const lines = createInterface({ input: worker.stdout, crlfDelay: Infinity })
    lines.on('line', (line) => {
      if (this._worker !== worker) return
      const event = /^(hide|edit)-(down|up)$/.exec(line)
      if (event) bindings.gameKey(event[1] as HexShortcutTarget, event[2] === 'down')
    })
    const finish = () => {
      if (this._worker !== worker) return
      this._worker = null
      bindings.resetGameKeys()
      warn('局内快捷键辅助检测未启动，仍可使用系统快捷键或主窗口的「海斗浮窗」。')
    }
    worker.once('error', finish)
    worker.once('close', finish)
  }

  stop() {
    const worker = this._worker
    this._worker = null
    if (worker && worker.exitCode === null && !worker.killed) worker.kill()
  }
}
