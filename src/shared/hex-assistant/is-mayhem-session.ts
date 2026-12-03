import type { GameflowSession } from '@shared/types/league-client/gameflow'

export function isMayhemSession(session: GameflowSession | null | undefined) {
  const queue = session?.gameData.queue
  return queue?.id === 2400 || queue?.gameMode === 'KIWI' || session?.map?.gameMode === 'KIWI'
}
