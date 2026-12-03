import { type IpcMainInvokeEvent, ipcMain } from 'electron'

import type { AkariIpcMain } from '../ipc'
import type { OverlayOwner } from './index'
import type { HexOverlayWindowController } from './overlay-window-controller'
import type { HexStatsLoader } from './stats-loader'

export class HexOverlayIpcHandlers {
  constructor(
    private readonly _overlay: HexOverlayWindowController,
    private readonly _stats: Pick<HexStatsLoader, 'initialize' | 'champions' | 'championAugments'>,
    private readonly _gameContext: () => { connected: boolean; gamePatch: string | null }
  ) {}

  register(ipc: AkariIpcMain, parent: OverlayOwner) {
    const requireRecommendationsWindow = (event: IpcMainInvokeEvent) => {
      const allowed = [parent.mainWindow.window, parent.secondaryWindow.window].some(
        (win) => win?.webContents === event.sender
      )
      if (!allowed || event.senderFrame !== event.sender.mainFrame) throw new Error('无效窗口')
    }

    ipc.onCall('hex-assistant-main', 'getChampionChoices', async (event) => {
      requireRecommendationsWindow(event)
      await this._stats.initialize()
      return this._stats.champions()
    })
    ipc.onCall(
      'hex-assistant-main',
      'getChampionAugments',
      async (event, id, rule = 'normal', history = false) => {
        requireRecommendationsWindow(event)
        if (
          !Number.isSafeInteger(id) ||
          id <= 0 ||
          (rule !== 'normal' && rule !== 'first-prismatic') ||
          typeof history !== 'boolean'
        ) {
          throw new Error('无效的英雄或海斗统计条件')
        }
        await this._stats.initialize()
        const { connected, gamePatch } = this._gameContext()
        return this._stats.championAugments(id, rule, connected, gamePatch, history)
      }
    )
    ipc.onCall('hex-assistant-main', 'openOverlay', (event) => {
      if (event.sender !== parent.mainWindow.window?.webContents) throw new Error('无效窗口')
      this._overlay.show()
    })
    ipcMain.handle('hex-overlay:read', (event) => {
      if (
        event.sender !== this._overlay.webContents ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error('无效窗口')
      return this._overlay.state()
    })
    ipcMain.handle('hex-overlay:act', (event, command) => {
      if (
        event.sender !== this._overlay.webContents ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error('无效窗口')
      return this._overlay.act(command)
    })
  }

  dispose() {
    ipcMain.removeHandler('hex-overlay:read')
    ipcMain.removeHandler('hex-overlay:act')
  }
}
