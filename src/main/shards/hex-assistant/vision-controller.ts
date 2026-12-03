import { app } from 'electron'
import { ChildProcess, spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { type HexVisionAugment, createSlotMatcher } from './vision-match'

type VisionBounds = { x: number; y: number; width: number; height: number }

export interface HexVisionFrame {
  slots: (number | null)[]
  bounds: VisionBounds | null
  status: 'waiting' | 'reading' | 'unavailable'
  message?: string
}

function isBounds(value: unknown): value is VisionBounds {
  if (!value || typeof value !== 'object') return false
  const rect = value as Partial<VisionBounds>
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    Number(rect.width) > 0 &&
    Number(rect.height) > 0
  )
}

function unavailable(message: string): HexVisionFrame {
  return { status: 'unavailable', slots: [], bounds: null, message }
}

export class HexVisionController {
  private _worker: ChildProcess | null = null
  private _watchdog: ReturnType<typeof setTimeout> | null = null

  start(catalog: readonly HexVisionAugment[], onFrame: (frame: HexVisionFrame) => void) {
    this.stop()

    if (process.platform !== 'win32') {
      onFrame(unavailable('自动识别需要 Windows，可以手动搜索。'))
      return
    }

    const root = app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked')
      : app.getAppPath()
    const script = join(root, 'resources', 'hex-vision', 'scan.ps1')
    const exe = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    )
    const worker = spawn(
      exe,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'RemoteSigned',
        '-File',
        script,
        '-OverlayProcessId',
        String(process.pid)
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    this._worker = worker
    worker.stdout.setEncoding('utf8')
    const lines = createInterface({ input: worker.stdout, crlfDelay: Infinity })
    const match = createSlotMatcher(catalog)
    let last = ''

    const publish = (frame: HexVisionFrame) => {
      const token = JSON.stringify(frame)
      if (last === token || this._worker !== worker) return
      last = token
      onFrame(frame)
    }
    const fail = (message: string) => {
      if (this._worker !== worker) return
      publish(unavailable(message))
      this.stop()
    }
    const resetWatchdog = () => {
      if (this._watchdog) clearTimeout(this._watchdog)
      this._watchdog = setTimeout(() => fail('屏幕识别未响应，可以手动搜索。'), 30000)
      this._watchdog.unref()
    }

    resetWatchdog()
    lines.on('line', (line) => {
      if (this._worker !== worker) return
      resetWatchdog()
      try {
        const data = JSON.parse(line)
        if (data.error === 'capture') {
          publish(unavailable('暂时无法读取游戏画面，可以手动搜索。'))
          return
        }
        if (data.error) {
          fail(
            data.error === 'missing-chinese-ocr'
              ? '请在 Windows 语言选项中安装简体中文光学字符识别，或手动搜索。'
              : 'Windows 文字识别未启动，可以手动搜索。'
          )
          return
        }

        const titles: unknown = data.titles
        if (
          !Array.isArray(titles) ||
          ![0, 3, 4].includes(titles.length) ||
          !titles.every((v) => typeof v === 'string')
        )
          return

        publish({
          slots: titles.map((title, i) => {
            const alternate = data.alternate?.[i]
            const compact = data.focused?.[i]
            return match(
              typeof alternate === 'string' ? [title, alternate] : [title],
              typeof compact === 'string' ? compact : ''
            )
          }),
          bounds: isBounds(data.bounds) ? data.bounds : null,
          status: titles.length ? 'reading' : 'waiting'
        })
      } catch {
        fail('屏幕识别数据异常，可以手动搜索。')
      }
    })
    worker.on('error', () => fail('无法启动 Windows 文字识别，可以手动搜索。'))
    worker.on('close', () => {
      lines.close()
      fail('Windows 文字识别已退出，可以手动搜索。')
    })
  }

  stop() {
    if (this._watchdog) clearTimeout(this._watchdog)
    this._watchdog = null
    const worker = this._worker
    this._worker = null
    if (worker && worker.exitCode === null && !worker.killed) worker.kill()
  }
}
