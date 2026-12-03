import { makeAutoObservable } from 'mobx'

export class GameClientSettings {
  terminateGameClientWithShortcut = false
  dodgeShortcut: string | null = null
  terminateShortcut: string | null = null

  constructor() {
    makeAutoObservable(this)
  }

  setTerminateGameClientWithShortcut(value: boolean) {
    this.terminateGameClientWithShortcut = value
  }

  setDodgeShortcut(shortcut: string | null) {
    this.dodgeShortcut = shortcut
  }

  setTerminateShortcut(shortcut: string | null) {
    this.terminateShortcut = shortcut
  }
}
