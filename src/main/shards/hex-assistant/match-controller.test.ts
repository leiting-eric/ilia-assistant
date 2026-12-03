import { EMPTY_PUUID } from '@shared/constants/common'
import { observable, runInAction } from 'mobx'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

import type { LeagueClientMain } from '../league-client'
import { loadGamePatch } from './game-patch-loader'
import { HexMatchController } from './match-controller'

const release = '16.23.8406595+branch.releases-16-23.code.publictencent'

it('reads patch metadata from the connected Tencent install if the single patch endpoint is unavailable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'hex-client-'))
  const meta = join(root, 'Game', 'code-metadata.json')
  try {
    await mkdir(join(root, 'Game'))
    await writeFile(meta, JSON.stringify({ version: release }))
    const request = vi.fn(async (url: string) => {
      if (url === '/data-store/v1/install-dir') return join(root, 'LeagueClient')
      throw new Error('client still initializing')
    })
    expect(await loadGamePatch(request)).toBe('16.23')
    await writeFile(meta, JSON.stringify({ version: 'unavailable' }))
    expect(await loadGamePatch(request)).toBeNull()
    request.mockResolvedValue(release)
    request.mockClear()
    expect(await loadGamePatch(request)).toBe('16.23')
    expect(request).toHaveBeenCalledTimes(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function setup(loadPatch: () => Promise<string | null>) {
  const client = observable({
    state: { isConnected: true, auth: { pid: 1 } },
    data: {
      champSelect: {
        session: {
          gameId: 42,
          localPlayerCellId: 3,
          myTeam: [{ cellId: 3, championId: 157 }]
        }
      },
      gameflow: {
        phase: 'ChampSelect',
        session: {
          gameData: {
            gameId: 42,
            queue: { id: 2400 },
            teamOne: [{ puuid: EMPTY_PUUID, summonerId: 2, championId: 13 }],
            playerChampionSelections: [{ puuid: EMPTY_PUUID, championId: 99 }]
          }
        }
      },
      summoner: { me: { puuid: EMPTY_PUUID, summonerId: 1 } }
    }
  })
  const overlay = { setPatch: vi.fn(), setGame: vi.fn() }
  const controller = new HexMatchController(
    client as unknown as LeagueClientMain,
    loadPatch,
    overlay
  )
  controller.start()
  return { client, controller, overlay }
}

afterEach(() => vi.useRealTimers())

it('retries while connected and rejects stale patch completions across a reconnect or disposal', async () => {
  vi.useFakeTimers()
  let late!: (patch: string) => void
  const load = vi
    .fn<() => Promise<string | null>>()
    .mockRejectedValueOnce(new Error('not ready'))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve
        })
    )
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('16.24')
  const { controller, overlay, client } = setup(load)
  try {
    await vi.advanceTimersByTimeAsync(2500)
    expect(load).toHaveBeenCalledTimes(2)
    runInAction(() => {
      client.state.isConnected = false
    })
    runInAction(() => {
      client.state.isConnected = true
    })
    late('16.23')
    await vi.advanceTimersByTimeAsync(3000)
    expect(overlay.setPatch).not.toHaveBeenCalledWith('16.23')
    expect(overlay.setPatch).toHaveBeenLastCalledWith('16.24')
    await vi.advanceTimersByTimeAsync(60000)
    expect(load).toHaveBeenCalledTimes(4)
    load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve
        })
    )
    runInAction(() => {
      client.state.auth.pid = 2
    })
    controller.dispose()
    late('16.25')
    await vi.advanceTimersByTimeAsync(60000)
    expect(overlay.setPatch).not.toHaveBeenCalledWith('16.25')
    expect(load).toHaveBeenCalledTimes(5)
  } finally {
    controller.dispose()
  }
})

it('uses only this game’s own champion pick, handles hidden PUUIDs and corrects itself on a roster update', () => {
  const { controller, overlay, client } = setup(async () => '16.23')
  const data = client.data
  try {
    runInAction(() => {
      data.gameflow.phase = 'InProgress'
    })
    expect(overlay.setGame).toHaveBeenLastCalledWith(42, 157)
    runInAction(() => {
      data.gameflow.session.gameData.teamOne[0].summonerId = 1
    })
    expect(overlay.setGame).toHaveBeenLastCalledWith(42, 13)
    runInAction(() => {
      data.gameflow.session.gameData.gameId = 43
      data.gameflow.session.gameData.teamOne.length = 0
    })
    expect(overlay.setGame).toHaveBeenLastCalledWith(43, 0)
  } finally {
    controller.dispose()
  }
})
