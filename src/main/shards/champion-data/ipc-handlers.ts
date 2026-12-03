import type { ChampionDataAutomationSettings } from '@shared/shards/champion-data/automation'
import type {
  ChampionDataSourcePreferences,
  FlashPosition,
  OpggChampionDataPreferences,
  Qq101ChampionDataPreferences
} from '@shared/types/champion-data'

import type { AkariIpcMain } from '../ipc'
import type { ChampionDataMainContext } from './context'
import { TftBoardLoader } from './tft/board-loader'

export class ChampionDataIpcHandlers {
  private readonly _tft = new TftBoardLoader()

  constructor(
    private readonly _context: ChampionDataMainContext,
    private readonly _ipc: AkariIpcMain
  ) {}

  register() {
    this._ipc.onCall(this._context.namespace, 'getTftBoard', () => this._tft.board())
    this._ipc.onCall(this._context.namespace, 'getTftBuild', (_, unit: string) =>
      this._tft.build(unit)
    )
    this._ipc.onCall(
      this._context.namespace,
      'setAutomation',
      (_, value: ChampionDataAutomationSettings) =>
        this._context.settingService.set('automation', value)
    )
    this._ipc.onCall(
      this._context.namespace,
      'setSourcePreferences',
      (_, value: ChampionDataSourcePreferences) =>
        this._context.settingService.set('sourcePreferences', value)
    )
    this._ipc.onCall(
      this._context.namespace,
      'setOpggPreferences',
      (_, value: OpggChampionDataPreferences) =>
        this._context.settingService.set('opggPreferences', value)
    )
    this._ipc.onCall(this._context.namespace, 'setFlashPosition', (_, value: FlashPosition) =>
      this._context.settingService.set('flashPosition', value)
    )
    this._ipc.onCall(
      this._context.namespace,
      'setQq101Preferences',
      (_, value: Qq101ChampionDataPreferences) =>
        this._context.settingService.set('qq101Preferences', value)
    )
  }
}
