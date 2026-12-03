import {
  DODGE_SHORTCUT_TARGET_ID,
  type GameClientMainContext,
  TERMINATE_GAME_CLIENT_SHORTCUT_TARGET_ID
} from './context'

export class GameClientShortcutController {
  constructor(private readonly context: GameClientMainContext) {}

  watch() {
    const { settings } = this.context

    if (settings.dodgeShortcut) {
      try {
        this.applyDodgeShortcut(settings.dodgeShortcut)
      } catch (error) {
        this.context.logger.warn('Could not restore champion select exit shortcut', error)
      }
    }

    if (settings.terminateShortcut) {
      this._registerTerminateShortcut(settings.terminateShortcut, 'initialize')
    }
  }

  applyDodgeShortcut(shortcut: string | null) {
    if (!shortcut) {
      this.context.keyboardShortcuts.unregisterByTargetId(DODGE_SHORTCUT_TARGET_ID)
      return
    }
    this.context.keyboardShortcuts.register(DODGE_SHORTCUT_TARGET_ID, shortcut, 'normal', () => {
      void this.context.gameClient
        .dodgeChampSelect()
        .catch((error) => this.context.logger.warn('Champion select exit failed', error))
    })
  }

  applyTerminateShortcutSettingSideEffect(shortcut: string | null) {
    if (shortcut === null) {
      this.context.keyboardShortcuts.unregisterByTargetId(TERMINATE_GAME_CLIENT_SHORTCUT_TARGET_ID)
      return
    }

    try {
      this._registerTerminateShortcut(shortcut, 'setting-change')
    } catch {
      this.context.logger.warn('Failed to register shortcut', shortcut)
      throw new Error('Failed to register shortcut')
    }
  }

  private _registerTerminateShortcut(shortcut: string, stage: 'initialize' | 'setting-change') {
    try {
      this.context.keyboardShortcuts.register(
        TERMINATE_GAME_CLIENT_SHORTCUT_TARGET_ID,
        shortcut,
        'normal',
        () => {
          if (this.context.settings.terminateGameClientWithShortcut) {
            void this.context.gameClient
              .terminateGameClient()
              .catch((error) => this.context.logger.warn('Game exit failed', error))
          }
        }
      )
    } catch {
      if (stage === 'initialize') {
        this.context.logger.warn('Failed to initialize register shortcut', shortcut)
      } else {
        throw new Error('Failed to register shortcut')
      }
    }
  }
}
