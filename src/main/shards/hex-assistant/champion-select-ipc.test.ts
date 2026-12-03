import type { IpcMainInvokeEvent } from 'electron'
import { expect, it, vi } from 'vitest'

import type { AkariIpcMain } from '../ipc'
import type { OverlayOwner } from './index'
import { HexOverlayIpcHandlers } from './ipc-handlers'
import type { HexOverlayWindowController } from './overlay-window-controller'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))

it('reads initialized stats for either recommendations window and rejects unrelated senders, frames and invalid queries', async () => {
  const calls = new Map<string, Parameters<AkariIpcMain['onCall']>[2]>()
  const ipc = {
    onCall: (_: string, name: string, callback: Parameters<AkariIpcMain['onCall']>[2]) =>
      calls.set(name, callback)
  }
  const main = { mainFrame: {} }
  const secondary = { mainFrame: {} }
  const owner = {
    mainWindow: { window: { webContents: main } },
    secondaryWindow: { window: { webContents: secondary } }
  }
  const event = (sender: typeof main, frame = sender.mainFrame) =>
    ({ sender, senderFrame: frame }) as IpcMainInvokeEvent

  let ready!: () => void
  const pending = new Promise<void>((resolve) => {
    ready = resolve
  })
  const stats = {
    initialize: () => pending,
    champions: vi.fn(() => [{ id: 157, name: '亚索' }]),
    championAugments: vi.fn()
  }
  let patch: string | null = null
  const handlers = new HexOverlayIpcHandlers({} as HexOverlayWindowController, stats, () => ({
    connected: true,
    gamePatch: patch
  }))
  handlers.register(ipc as unknown as AkariIpcMain, owner as unknown as OverlayOwner)
  const read = calls.get('getChampionAugments')!
  const choices = calls.get('getChampionChoices')!
  const result = read(event(secondary), 157)
  expect(stats.championAugments).not.toHaveBeenCalled()
  patch = '16.23'
  ready()
  await result
  expect(stats.championAugments).toHaveBeenCalledWith(157, 'normal', true, '16.23', false)
  await read(event(main), 103, 'first-prismatic', true)
  expect(stats.championAugments).toHaveBeenLastCalledWith(
    103,
    'first-prismatic',
    true,
    '16.23',
    true
  )
  await expect(choices(event(secondary))).resolves.toEqual([{ id: 157, name: '亚索' }])
  for (const sender of [event(main, {}), event({ mainFrame: {} })]) {
    await expect(read(sender, 157)).rejects.toThrow('无效窗口')
    await expect(choices(sender)).rejects.toThrow('无效窗口')
  }
  for (const args of [[0], [1.5], [157, 'arena'], [157, 'normal', 'true']]) {
    await expect(read(event(main), ...args)).rejects.toThrow('无效的英雄')
  }
  expect(stats.championAugments).toHaveBeenCalledTimes(2)
})
