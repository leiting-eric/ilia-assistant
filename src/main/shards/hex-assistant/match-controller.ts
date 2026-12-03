import { EMPTY_PUUID } from '@shared/constants/common'
import { type IReactionDisposer, compareStructural, reaction } from 'mobx'

import type { LeagueClientMain } from '../league-client'
import type { HexOverlayWindowController } from './overlay-window-controller'

export class HexMatchController {
  private _disposers: IReactionDisposer[] = []
  private _generation = 0
  private _retry?: ReturnType<typeof setTimeout>
  private _pick: { game: number; hero: number } | null = null

  constructor(
    private readonly _client: Pick<LeagueClientMain, 'state' | 'data'>,
    private readonly _loadPatch: () => Promise<string | null>,
    private readonly _overlay: Pick<HexOverlayWindowController, 'setPatch' | 'setGame'>
  ) {}

  start() {
    this._disposers.push(
      reaction(
        () => (this._client.state.isConnected ? this._client.state.auth?.pid : null),
        (pid) => {
          const generation = ++this._generation
          clearTimeout(this._retry)
          this._pick = null
          this._overlay.setPatch(null)
          if (pid) void this._refreshPatch(generation, 2000)
        },
        { fireImmediately: true }
      ),
      reaction(
        () => {
          if (!this._client.state.isConnected) return null
          const { gameflow, champSelect, summoner } = this._client.data
          const selection = champSelect.session
          const pick =
            gameflow.phase === 'ChampSelect' && selection?.gameId && !selection.isSpectating
              ? {
                  game: selection.gameId,
                  hero:
                    selection.myTeam?.find((p) => p.cellId === selection.localPlayerCellId)
                      ?.championId || 0
                }
              : null
          const session = gameflow.session
          const roster = session?.gameData
          const active =
            gameflow.phase === 'InProgress' &&
            (session?.map?.gameMode === 'KIWI' ||
              roster?.queue?.gameMode === 'KIWI' ||
              roster?.queue?.id === 2400)
          const game = active && roster?.gameId ? roster.gameId : null
          const me = summoner.me
          let hero = 0
          if (game && roster && me) {
            const team = [...(roster.teamOne ?? []), ...(roster.teamTwo ?? [])]
            if (me.puuid && me.puuid !== EMPTY_PUUID) {
              hero =
                roster.playerChampionSelections?.find((s) => s.puuid === me.puuid)?.championId ||
                team.find((s) => s.puuid === me.puuid)?.championId ||
                0
            }
            if (!hero && me.summonerId > 0)
              hero = team.find((s) => s.summonerId === me.summonerId)?.championId || 0
          }
          return { pick, game, hero }
        },
        (context) => {
          if (context?.pick) this._pick = context.pick
          const game = context?.game ?? null
          const pick = this._pick
          this._overlay.setGame(game, context?.hero || (pick && pick.game === game ? pick.hero : 0))
        },
        { fireImmediately: true, equals: compareStructural }
      )
    )
  }

  private async _refreshPatch(generation: number, delay: number) {
    const patch = await this._loadPatch().catch(() => null)
    if (generation !== this._generation) return
    if (patch) {
      this._overlay.setPatch(patch)
      return
    }
    this._retry = setTimeout(
      () => void this._refreshPatch(generation, Math.min(delay * 2, 30_000)),
      delay
    )
  }

  dispose() {
    ++this._generation
    clearTimeout(this._retry)
    this._disposers.splice(0).forEach((dispose) => dispose())
  }
}
