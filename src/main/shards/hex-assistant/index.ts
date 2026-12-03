import { type IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import { app } from 'electron'
import { join } from 'node:path'

import { AkariIpcMain } from '../ipc'
import { LeagueClientMain } from '../league-client'
import { LoggerFactoryMain } from '../logger-factory'
import { SettingFactoryMain } from '../setting-factory'
import { WindowManagerMain } from '../window-manager'
import { loadGamePatch } from './game-patch-loader'
import { HexOverlayIpcHandlers } from './ipc-handlers'
import { HexMatchController } from './match-controller'
import { HexOverlayWindowController } from './overlay-window-controller'
import { HexStatsLoader } from './stats-loader'

export type OverlayOwner = Pick<WindowManagerMain, 'mainWindow' | 'secondaryWindow'>

@Shard('hex-assistant-main')
export class HexAssistantMain implements IAkariShardInitDispose {
  private readonly _stats: HexStatsLoader
  private readonly _overlay: HexOverlayWindowController
  private readonly _handlers: HexOverlayIpcHandlers
  private readonly _match: HexMatchController
  private _gamePatch: string | null = null
  private _refresh?: ReturnType<typeof setInterval>

  constructor(
    private readonly _ipc: AkariIpcMain,
    private readonly _client: LeagueClientMain,
    private readonly _windows: WindowManagerMain,
    loggerFactory: LoggerFactoryMain,
    private readonly _settingFactory: SettingFactoryMain
  ) {
    const logger = loggerFactory.create('hex-assistant-main')
    this._stats = new HexStatsLoader({
      cacheDir: join(app.getPath('userData'), 'hex-stats'),
      bundleDir: join(app.getAppPath(), 'resources', 'hex-assistant')
    })
    this._overlay = new HexOverlayWindowController(
      this._stats,
      (message) => logger.warn(message),
      (keys) => this._settingFactory.setSetting('hex-assistant-main', 'overlayShortcuts', keys)
    )
    this._handlers = new HexOverlayIpcHandlers(this._overlay, this._stats, () => ({
      connected: this._client.state.isConnected,
      gamePatch: this._gamePatch
    }))
    this._match = new HexMatchController(
      this._client,
      () =>
        loadGamePatch(async (url) => (await this._client.http.get(url, { timeout: 5000 })).data),
      {
        setGame: (game, hero) => this._overlay.setGame(game, hero),
        setPatch: (patch) => {
          this._gamePatch = patch
          this._overlay.setPatch(patch)
          this._ipc.sendEvent('hex-assistant-main', 'championAugmentsChanged')
        }
      }
    )
  }

  async onInit() {
    if (process.platform !== 'win32') return
    this._handlers.register(this._ipc, this._windows)
    this._overlay.restoreShortcuts(
      await this._settingFactory.getSetting('hex-assistant-main', 'overlayShortcuts')
    )
    await this._stats.initialize()
    const update = () => {
      void this._stats
        .refreshSnapshot()
        .catch(() => {})
        .then(() => {
          this._overlay.publish()
          this._ipc.sendEvent('hex-assistant-main', 'championAugmentsChanged')
        })
    }
    update()
    this._refresh = setInterval(update, 6 * 3600_000)
    this._match.start()
  }

  async onDispose() {
    clearInterval(this._refresh)
    this._match.dispose()
    this._overlay.dispose()
    this._handlers.dispose()
  }
}
