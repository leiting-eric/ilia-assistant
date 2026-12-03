import { gamePatch } from '@shared/hex-assistant/stats'
import { readFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize } from 'node:path'

/** Both paths are obtained from the same connected client, including on multi-install systems. */
export async function loadGamePatch(request: (url: string) => Promise<unknown>) {
  const fromClient = gamePatch(await request('/lol-patch/v1/game-version').catch(() => null))
  if (fromClient) return fromClient

  const install = await request('/data-store/v1/install-dir').catch(() => null)
  if (typeof install !== 'string' || !isAbsolute(install)) return null
  const path = normalize(install)
  // Tencent separates LeagueClient and Game. International installs put Game under the root.
  const root = basename(path).toLowerCase() === 'leagueclient' ? dirname(path) : path
  const game = basename(path).toLowerCase() === 'game' ? path : join(root, 'Game')
  try {
    const raw = await readFile(join(game, 'code-metadata.json'), 'utf8')
    return gamePatch(JSON.parse(raw).version)
  } catch {
    return null
  }
}
