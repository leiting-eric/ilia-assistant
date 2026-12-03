/// <reference types="vite/client" />
import {
  TFT_BOARD_URL,
  metaUnitUrl,
  tftBoardSchema,
  tftBuildSchema,
  tftUnits
} from '@shared/tft/catalog'
import { WebContentsView, app, session } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'

import reader from './page-reader.js?raw'

const ttl = 30 * 60_000
const timeout = 18_000

// Remote sites run without the application's preload, IPC bridge, local protocols or user profile.
async function readPublicPage(url: string): Promise<unknown> {
  if (app.commandLine.hasSwitch('hex-smoke-offline')) throw new Error('Offline smoke profile')
  const origin = new URL(url).origin
  const partition = session.fromPartition('tft-public-stats')
  partition.setPermissionCheckHandler(() => false)
  partition.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  const view = new WebContentsView({
    webPreferences: {
      session: partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      images: false,
      backgroundThrottling: false
    }
  })
  const contents = view.webContents
  const close = () => {
    if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
  }
  const expires = Date.now() + timeout
  const timer = setTimeout(close, timeout)
  const denyDownload = (event: Electron.Event) => event.preventDefault()
  partition.on('will-download', denyDownload)
  app.once('before-quit', close)
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, target) => {
    if (new URL(target).origin !== origin) event.preventDefault()
  })
  contents.on('will-redirect', (event, target, _inPage, mainFrame) => {
    if (mainFrame && new URL(target).origin !== origin) event.preventDefault()
  })

  try {
    // A fully rendered page may have long-running requests. Read after DOM readiness.
    let failed = false
    void contents.loadURL(url).catch(() => {
      failed = true
    })
    while (!failed && !contents.isDestroyed() && Date.now() < expires) {
      if (contents.getURL().startsWith(origin + '/')) {
        const value = await contents.executeJavaScriptInIsolatedWorld(624, [{ code: reader }])
        if (value) return value
      }
      await delay(450)
    }
    throw new Error('TFT source unavailable or page layout changed')
  } finally {
    clearTimeout(timer)
    app.removeListener('before-quit', close)
    partition.removeListener('will-download', denyDownload)
    close()
  }
}

export class TftBoardLoader {
  private readonly pending = new Map<string, Promise<unknown>>()
  private readonly cache = new Map<string, { time: number; value: unknown }>()

  private async read<T>(url: string, parse: (input: unknown) => T): Promise<T> {
    const valid = this.cache.get(url)
    if (valid && Date.now() - valid.time < ttl) return valid.value as T
    const running = this.pending.get(url)
    if (running) return running as Promise<T>
    if (this.pending.size >= 3) throw new Error('TFT sources busy')
    const task = readPublicPage(url)
      .then((input) => {
        const value = parse(input)
        this.cache.set(url, { time: Date.now(), value })
        return value
      })
      .finally(() => this.pending.delete(url))
    this.pending.set(url, task)
    return task
  }

  board() {
    return this.read(TFT_BOARD_URL, (input) => {
      const result = z.object({ patch: z.string(), comps: z.array(z.unknown()) }).parse(input)
      return tftBoardSchema.parse({ ...result, date: new Date().toISOString() })
    })
  }

  build(unit: string) {
    const url = metaUnitUrl(unit)
    if (!url) throw new Error('Unknown S19 unit')
    return this.read(url, (input) => {
      const result = z
        .object({ name: z.literal(tftUnits[unit].name), items: z.array(z.string()) })
        .parse(input)
      return tftBuildSchema.parse({ items: result.items, date: new Date().toISOString() })
    })
  }
}
