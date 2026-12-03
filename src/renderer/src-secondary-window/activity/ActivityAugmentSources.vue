<template>
  <section
    data-testid="activity-augment-sources"
    :data-champion-id="championId"
    class="@container min-w-0"
  >
    <h3 class="m-0 mb-2 text-sm font-semibold">
      {{
        championId
          ? t('activity.augmentSources.title', { name: resources.champions.name(championId) })
          : t('activity.augmentSources.waiting')
      }}
    </h3>
    <div
      v-if="championId"
      class="grid min-w-0 items-start gap-2 @min-[460px]:grid-cols-2 @min-[840px]:grid-cols-3"
    >
      <section
        v-for="source in sources"
        :key="source"
        :data-testid="`activity-source-${source}`"
        class="min-w-0 rounded-md border border-solid border-black/10 dark:border-white/12"
        :class="{ '@min-[460px]:col-span-2 @min-[840px]:col-span-1': source === 'aramhex' }"
      >
        <button
          type="button"
          :data-testid="`activity-toggle-${source}`"
          :aria-controls="`activity-augments-${source}`"
          :aria-expanded="expanded[source]"
          class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border-0 bg-black/3 px-2.5 py-1.5 text-left text-xs font-semibold text-inherit hover:bg-black/6 dark:bg-white/5 dark:hover:bg-white/10"
          @click="expanded[source] = !expanded[source]"
        >
          <span>{{ t(`activity.augmentSources.names.${source}`) }}</span>
          <NIcon aria-hidden="true" :class="{ '-rotate-90': !expanded[source] }"
            ><ChevronDown
          /></NIcon>
        </button>
        <div
          v-show="expanded[source]"
          :id="`activity-augments-${source}`"
          class="min-w-0 px-2.5 py-1.5"
        >
          <AramHexRecommendations
            v-if="source === 'aramhex' && appCommon.isWindows"
            :activity-champion="championId"
          />
          <span v-else-if="source === 'aramhex'" class="text-xs">{{
            t('activity.augmentSources.disabled')
          }}</span>
          <template v-else-if="readings[source].status === 'ready'">
            <div
              v-if="readings[source].region || readings[source].version || readings[source].date"
              class="mb-1 text-[11px] opacity-65"
            >
              {{
                [
                  readings[source].region
                    ? t(`opgg.filters.regions.${readings[source].region}`)
                    : null,
                  readings[source].version,
                  readings[source].date
                ]
                  .filter(Boolean)
                  .join(' · ')
              }}
            </div>
            <div :class="{ 'max-h-80 overflow-y-auto': showAll[source] }">
              <table class="w-full border-collapse text-left text-xs tabular-nums">
                <thead class="sticky top-0 bg-(--n-color) text-[11px] opacity-75">
                  <tr>
                    <th class="py-0.5 font-normal">{{ t('opgg.aramHex.augment') }}</th>
                    <th
                      v-for="column in columns[source]"
                      :key="column"
                      class="px-1 text-right font-normal whitespace-nowrap"
                    >
                      {{ t(column) }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in readings[source].rows.slice(0, showAll[source] ? undefined : 3)"
                    :key="row.id"
                    :data-augment-id="row.id"
                  >
                    <td class="py-0.5">{{ resources.augments.name(row.id) }}</td>
                    <td
                      v-for="(value, index) in row.values"
                      :key="index"
                      class="px-1 text-right whitespace-nowrap"
                    >
                      {{ value ?? t('opgg.aramHex.missing') }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <NButton
              v-if="readings[source].rows.length > 3"
              text
              size="tiny"
              :aria-expanded="showAll[source]"
              @click="showAll[source] = !showAll[source]"
            >
              {{
                t(
                  showAll[source]
                    ? 'activity.augmentSources.showLess'
                    : 'activity.augmentSources.showAll',
                  { count: readings[source].rows.length }
                )
              }}
            </NButton>
          </template>
          <div v-else role="status" class="flex items-center gap-2 text-xs opacity-75">
            {{ t(`activity.augmentSources.${readings[source].status}`) }}
            <NButton
              v-if="readings[source].status === 'error'"
              text
              size="tiny"
              @click="retry(source)"
            >
              {{ t('opgg.aramHex.retry') }}
            </NButton>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useAppCommonStore } from '@renderer-shared/shards/app-common/store'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useChampionData } from '@secondary-window/context'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import AramHexRecommendations from '@secondary-window/sources/AramHexRecommendations.vue'
import { ChevronDown } from '@vicons/ionicons5'
import { useTranslation } from 'i18next-vue'
import { NButton, NIcon } from 'naive-ui'
import { computed, reactive, watch } from 'vue'

import { opggAugmentReading, qq101AugmentReading } from './augment-references'

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const appCommon = useAppCommonStore()
const client = useLeagueClientStore()
const store = useChampionDataStore()
const { opgg, qq101 } = useChampionData()

const sources = ['aramhex', 'opgg', 'qq101'] as const
const columns = {
  opgg: ['qq101.details.grade', 'opgg.champion.augmentPerformance', 'opgg.champion.augmentPopular'],
  qq101: ['qq101.details.grade', 'qq101.details.pickRate']
} as const
const expanded = reactive({ aramhex: true, opgg: true, qq101: true })
const showAll = reactive({ opgg: false, qq101: false })
const championId = computed(() => {
  const session = client.champSelect.session
  return (
    session?.myTeam.find((player) => player.cellId === session.localPlayerCellId)?.championId ?? 0
  )
})
const readings = computed(() => ({
  opgg: opggAugmentReading(
    opgg.controller.currentGamePage,
    championId.value,
    store.sourceStates.opgg.canRequest
  ),
  qq101: qq101AugmentReading(
    qq101.controller.pages.currentGamePage,
    championId.value,
    store.sourceStates.qq101.canRequest
  )
}))

watch(championId, () => {
  showAll.opgg = false
  showAll.qq101 = false
})

function retry(source: 'opgg' | 'qq101') {
  if (source === 'opgg') {
    const id = opgg.controller.currentGamePageId
    if (id !== null) void opgg.controller.refresh(id)
    return
  }
  const page = qq101.controller.pages.currentGamePage
  if (page) void qq101.controller.pages.refresh(page.id)
}
</script>
