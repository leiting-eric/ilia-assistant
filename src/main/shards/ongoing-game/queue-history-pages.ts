import type { Game } from '@shared/types/league-client/match-history'

type Page = Pick<Game, 'gameId' | 'queueId'>

export async function collectQueueHistory<T extends Page>(options: {
  queueId: number
  count: number
  startIndex: number
  fetchPage: (first: number, last: number) => Promise<T[]>
  publish: (games: T[]) => void
  signal: AbortSignal
}): Promise<{ games: T[]; status: 'loaded' | 'exhausted' | 'limited' }> {
  const { count, queueId, fetchPage, publish, signal } = options
  const games: T[] = []
  const seen = new Set<number>()
  const scanLimit = Math.max(200, count * 2)
  let scanned = 0

  while (scanned < scanLimit) {
    signal.throwIfAborted()
    const pageSize = Math.min(20, scanLimit - scanned)
    const first = options.startIndex + scanned
    const page = await fetchPage(first, first + pageSize - 1)
    signal.throwIfAborted()
    const previousSeen = seen.size
    const previousCount = games.length

    for (const game of page) {
      if (seen.has(game.gameId)) continue
      seen.add(game.gameId)
      if (game.queueId === queueId && games.length < count) games.push(game)
    }

    if (games.length > previousCount) publish([...games])
    if (games.length >= count) return { games, status: 'loaded' }
    if (page.length < pageSize) return { games, status: 'exhausted' }
    if (seen.size === previousSeen) return { games, status: 'limited' }
    scanned += page.length
  }

  return { games, status: 'limited' }
}
