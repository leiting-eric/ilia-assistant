<template>
  <section
    :data-testid="compact ? 'activity-aramhex-recommendations' : 'aramhex-recommendations'"
    class="flex min-w-0 flex-col gap-2"
    :class="{ 'p-3': !compact }"
  >
    <div :class="compact ? 'flex flex-wrap items-center gap-x-2 gap-y-1' : 'contents'">
      <div class="flex flex-wrap items-end gap-2">
        <label v-if="!compact" class="min-w-36 flex-1 text-xs">
          {{ t('opgg.aramHex.champion') }}
          <NSelect
            data-testid="aramhex-champion"
            class="mt-1"
            size="small"
            filterable
            :value="inMatch && !manualHero ? 0 : championId || null"
            :options="heroOptions"
            :placeholder="t('opgg.aramHex.champion')"
            :aria-label="t('opgg.aramHex.champion')"
            @update:value="(id: number) => (manualHero = id || null)"
          />
        </label>
        <label :class="compact ? 'w-28 text-xs' : 'w-32 text-xs'">
          <span v-if="!compact">{{ t('opgg.aramHex.rule') }}</span>
          <NSelect
            v-model:value="rule"
            :class="{ 'mt-1': !compact }"
            :size="compact ? 'tiny' : 'small'"
            :options="ruleOptions"
            :aria-label="t('opgg.aramHex.rule')"
          />
        </label>
      </div>
      <div
        v-if="result"
        data-testid="aramhex-meta"
        role="status"
        class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-black/60 dark:text-white/65"
      >
        <span v-if="!compact">{{ t('opgg.aramHex.source') }}</span>
        <span v-if="result.patch">{{
          t('opgg.aramHex.snapshot', { patch: result.patch, date: result.date.slice(0, 10) })
        }}</span>
        <NTag v-if="result.status === 'offline'" size="small" :bordered="false">{{
          t('opgg.aramHex.offline')
        }}</NTag>
        <template v-if="historyAvailable">
          <span>{{
            result.status === 'unknown'
              ? t('opgg.aramHex.unknown')
              : t('opgg.aramHex.mismatch', { patch: result.gamePatch })
          }}</span>
          <NButton size="tiny" @click="historical = !historical">{{
            t(historical ? 'opgg.aramHex.closeHistory' : 'opgg.aramHex.viewHistory')
          }}</NButton>
        </template>
      </div>
    </div>
    <div v-if="catalogFailed || queryFailed" role="status" class="flex items-center gap-2">
      {{ t('opgg.aramHex.error') }}
      <NButton size="small" @click="revision++">{{ t('opgg.aramHex.retry') }}</NButton>
    </div>
    <NSpin v-else-if="!catalogLoaded || (championId && !result)" class="m-auto" size="small" />
    <NEmpty
      v-else-if="!championId || !result"
      class="m-auto"
      :description="t(inMatch ? 'opgg.aramHex.waiting' : 'opgg.aramHex.noHeroes')"
    />
    <NEmpty
      v-else-if="!result.rows.length"
      class="m-auto"
      :description="
        t(historyAvailable && !historical ? 'opgg.aramHex.noCurrent' : 'opgg.aramHex.noSamples')
      "
    />
    <template v-else>
      <NInput
        v-if="!compact || showAll"
        v-model:value="search"
        data-testid="aramhex-search"
        size="small"
        clearable
        :placeholder="t('opgg.aramHex.search')"
        :aria-label="t('opgg.aramHex.search')"
      />
      <NScrollbar
        :class="compact ? (showAll ? 'max-h-80' : '') : 'min-h-0 flex-1'"
        :style="compact && showAll ? { maxHeight: '20rem' } : undefined"
      >
        <NTable
          size="small"
          :single-line="true"
          class="tabular-nums"
          :class="{ 'summary-table': compact }"
        >
          <thead>
            <tr>
              <th>{{ t('opgg.aramHex.augment') }}</th>
              <th>
                {{
                  t(
                    historyAvailable && historical
                      ? 'opgg.aramHex.historyRate'
                      : 'opgg.aramHex.rate'
                  )
                }}
              </th>
              <th>{{ t('opgg.aramHex.samples') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in compact && !showAll ? filtered.slice(0, 3) : filtered" :key="row.id">
              <td>{{ row.name }}</td>
              <td>
                {{
                  row.winRate == null
                    ? t('opgg.aramHex.missing')
                    : (row.winRate * 100).toFixed(2) + '%'
                }}
              </td>
              <td>
                {{ row.games?.toLocaleString() ?? t('opgg.aramHex.missing') }}
                <NTag v-if="row.lowSample" size="tiny" type="warning" :bordered="false">{{
                  t('opgg.aramHex.lowSample')
                }}</NTag>
              </td>
            </tr>
          </tbody>
        </NTable>
        <NEmpty v-if="!filtered.length" class="my-3" :description="t('opgg.aramHex.noMatches')" />
      </NScrollbar>
      <NButton
        v-if="compact && result.rows.length > 3"
        text
        size="tiny"
        class="self-start"
        :aria-expanded="showAll"
        @click="toggleRows"
      >
        {{
          t(showAll ? 'activity.augmentSources.showLess' : 'activity.augmentSources.showAll', {
            count: result.rows.length
          })
        }}
      </NButton>
      <div v-if="!compact || showAll" class="text-xs text-black/55 dark:text-white/55">
        {{ t('opgg.aramHex.definition') }}
      </div>
      <small v-else class="text-[10px] opacity-65">AramHex · CC BY-NC 4.0</small>
    </template>
  </section>
</template>

<script setup lang="ts">
import { useInstance } from '@renderer-shared/shards'
import { AkariIpcRenderer } from '@renderer-shared/shards/ipc'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useChampionData } from '@secondary-window/context'
import type { HexChoice } from '@shared/hex-assistant/overlay'
import type { AramHexChampionStats, AramHexRule } from '@shared/hex-assistant/stats'
import { useTranslation } from 'i18next-vue'
import { NButton, NEmpty, NInput, NScrollbar, NSelect, NSpin, NTable, NTag } from 'naive-ui'
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'

const { t } = useTranslation()
const props = defineProps<{ activityChampion?: number }>()
const compact = computed(() => props.activityChampion !== undefined)
const showAll = ref(false)
const ipc = useInstance(AkariIpcRenderer)
const client = useLeagueClientStore()
const { game } = useChampionData()
const active = ref(true)
const revision = ref(0)
const rule = ref<AramHexRule>('normal')
const manualHero = ref<number | null>(null)
const historical = ref(false)
const search = ref('')
function toggleRows() {
  showAll.value = !showAll.value
  search.value = ''
}
const champions = shallowRef<HexChoice[]>([])
const result = shallowRef<AramHexChampionStats | null>(null)
const catalogFailed = ref(false)
const catalogLoaded = ref(false)
const queryFailed = ref(false)

const inMatch = computed(
  () =>
    client.isConnected &&
    ['ChampSelect', 'GameStart', 'InProgress', 'Reconnect'].some(
      (phase) => phase === client.gameflow.phase
    )
)
const currentChampion = computed(() => {
  if (client.gameflow.phase === 'ChampSelect') {
    const session = client.champSelect.session
    return (
      session?.myTeam.find((player) => player.cellId === session.localPlayerCellId)?.championId ?? 0
    )
  }
  return game.championId
})
const championId = computed(
  () =>
    props.activityChampion ??
    manualHero.value ??
    (inMatch.value ? currentChampion.value : (champions.value[0]?.id ?? 0))
)
const heroOptions = computed(() => {
  const options = champions.value.map((hero) => ({ value: hero.id, label: hero.name }))
  if (inMatch.value) {
    const name = champions.value.find((hero) => hero.id === currentChampion.value)?.name
    options.unshift({
      value: 0,
      label: name ? t('opgg.aramHex.followNamed', { name }) : t('opgg.aramHex.follow')
    })
  }
  return options
})
const ruleOptions = computed(() => [
  { value: 'normal', label: t('opgg.aramHex.normal') },
  { value: 'first-prismatic', label: t('opgg.aramHex.prismatic') }
])
const historyAvailable = computed(
  () => result.value?.status === 'unknown' || result.value?.status === 'mismatch'
)
const filtered = computed(() => {
  const term = search.value.trim()
  return (result.value?.rows ?? []).filter(
    (row) => !term || row.name.includes(term) || String(row.id) === term
  )
})

onActivated(() => {
  active.value = true
})
onDeactivated(() => {
  active.value = false
})

watch(
  () => client.gameflow.phase,
  (phase) => {
    if (phase === 'ChampSelect') manualHero.value = null
  },
  { flush: 'sync' }
)

watch(
  [championId, rule],
  () => {
    historical.value = false
    search.value = ''
    showAll.value = false
  },
  { flush: 'sync' }
)

watch(
  [active, revision],
  async ([shown], _, onCleanup) => {
    if (compact.value) {
      catalogLoaded.value = true
      return
    }
    if (!shown) return
    let current = true
    onCleanup(() => {
      current = false
    })
    catalogFailed.value = false
    try {
      const items = await ipc.call<HexChoice[]>('hex-assistant-main', 'getChampionChoices')
      if (current) {
        champions.value = items.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
        catalogLoaded.value = true
      }
    } catch {
      if (current) catalogFailed.value = true
    }
  },
  { immediate: true }
)

watch(
  [active, championId, rule, historical, revision],
  async ([shown, id, selectedRule, includeHistorical], _, onCleanup) => {
    result.value = null
    queryFailed.value = false
    if (!shown || !id) return
    let current = true
    onCleanup(() => {
      current = false
    })
    try {
      const response = await ipc.call<AramHexChampionStats>(
        'hex-assistant-main',
        'getChampionAugments',
        id,
        selectedRule,
        includeHistorical
      )
      if (current) result.value = response
    } catch {
      if (current) queryFailed.value = true
    }
  },
  { immediate: true }
)

ipc.onEventVue('hex-assistant-main', 'championAugmentsChanged', () => {
  revision.value++
})
</script>

<style scoped>
.summary-table :deep(th),
.summary-table :deep(td) {
  padding: 2px 6px;
  font-size: 12px;
}
</style>
