import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

import TftBoardView from './TftBoardView.vue'

const storage = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@vueuse/core', async (loadOriginal) => {
  const { ref } = await import('vue')
  return {
    ...(await loadOriginal<typeof import('@vueuse/core')>()),
    useLocalStorage: (key: string, fallback: unknown) => ref(storage.get(key) ?? fallback)
  }
})
vi.mock('@renderer-shared/shards', () => ({
  useInstance: () => ({ call: vi.fn().mockRejectedValue(new Error('offline')) })
}))
vi.mock('@renderer-shared/shards/ipc', () => ({ AkariIpcRenderer: class {} }))
vi.mock('i18next-vue', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('TFT activity board', () => {
  beforeEach(() => storage.clear())
  const render = () => renderToString(createSSRApp(TftBoardView))

  it('shows the offline table and recovers from an invalid stored board', async () => {
    storage.set('haidou.tft.s19.board.v1', { patch: '18.9' })
    const html = await render()
    expect(html).toContain('花式射手 薇恩')
    expect(html).toContain('63.63%')
    expect(html).not.toContain('data-testid="tft-detail"')
  })

  it('restores the pinned comp with separate builds, effect matches and source links', async () => {
    storage.set('haidou.tft.s19.selected', '编舞师 阿狸/拉露恩')
    const html = await render()
    for (const value of [
      'data-testid="tft-detail"',
      '舞蹈派对',
      '蓝霸符',
      '朔极之矛',
      '19_Ahri?set=TFTSet19',
      'Alune19?set=TFTSet19',
      '16.32%'
    ]) {
      expect(html).toContain(value)
    }
  })

  it('explains when the previously chosen comp has left the board', async () => {
    storage.set('haidou.tft.s19.selected', 'retired')
    expect(await render()).toContain('activity.tft.expired')
  })
})
