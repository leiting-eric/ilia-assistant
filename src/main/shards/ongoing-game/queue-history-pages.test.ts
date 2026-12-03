import { describe, expect, it } from 'vitest'

import { collectQueueHistory } from './queue-history-pages'

describe('current queue match history', () => {
  it('publishes partial results, ignores other queues and overlapping game IDs, and stops at the target', async () => {
    const history = Array.from({ length: 90 }, (_, i) => ({ gameId: i, queueId: i % 2 ? 0 : 2400 }))
    history[20] = history[18]
    const progress: number[] = []
    const { games, status } = await collectQueueHistory({
      queueId: 2400,
      count: 20,
      startIndex: 0,
      signal: new AbortController().signal,
      fetchPage: async (first, last) => history.slice(first, last + 1),
      publish: (games) => progress.push(games.length)
    })

    expect(progress).toEqual([10, 19, 20])
    expect(status).toBe('loaded')
    expect(games.at(-1)?.gameId).toBe(40)
    expect(new Set(games.map((game) => game.gameId)).size).toBe(20)
  })

  it('reports an exhausted short history and distinguishes a repeating server page', async () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ gameId: i, queueId: 2400 }))
    const options = {
      queueId: 2400,
      count: 21,
      startIndex: 2,
      signal: new AbortController().signal,
      publish: () => {}
    }
    expect(
      await collectQueueHistory({ ...options, fetchPage: async (first) => history.slice(first) })
    ).toMatchObject({ status: 'exhausted', games: history.slice(2) })
    expect(await collectQueueHistory({ ...options, fetchPage: async () => history })).toMatchObject(
      { status: 'limited', games: history }
    )
  })
})
