import { useSecondaryWindowStore } from '@renderer-shared/shards/window-manager/store'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import type { ChampionDataSourceId } from '@shared/types/champion-data'
import { computed, ref, watch } from 'vue'

export interface ChampionDataSourceOption {
  id: RecommendationSource
  enabled: boolean
}

// The local augment library has no loadout settings or automatic rune actions.
export type RecommendationSource = ChampionDataSourceId | 'aramhex'

export function useChampionDataSources(aramHexAvailable: () => boolean) {
  const store = useChampionDataStore()
  const windowStore = useSecondaryWindowStore()

  const sourceTab = ref<RecommendationSource | null>(null)

  const sources = computed<ChampionDataSourceOption[]>(() => {
    const options = store.visibleSources.map((id) => ({
      id,
      enabled: store.sourceStates[id].enabled
    }))

    return [
      ...options.filter((source) => source.enabled),
      ...(aramHexAvailable() ? [{ id: 'aramhex' as const, enabled: true }] : []),
      ...options.filter((source) => !source.enabled)
    ]
  })

  const activeSource = computed(() => {
    if (
      sourceTab.value &&
      sources.value.some((source) => source.id === sourceTab.value && source.enabled)
    ) {
      return sourceTab.value
    }

    return store.effectiveDefaultSource ?? (aramHexAvailable() ? 'aramhex' : null)
  })

  const selectSource = (source: RecommendationSource) => {
    if (sources.value.some((option) => option.id === source && option.enabled)) {
      sourceTab.value = source
    }
  }

  watch(
    () => windowStore.show,
    (shown) => {
      if (shown) {
        sourceTab.value = null
      }
    },
    { flush: 'sync' }
  )

  return { sources, activeSource, selectSource }
}
