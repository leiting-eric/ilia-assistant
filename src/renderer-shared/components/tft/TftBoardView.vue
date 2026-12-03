<template>
  <NScrollbar>
    <section
      data-testid="tft-board"
      class="mx-auto box-border flex w-full max-w-4xl flex-col gap-3 p-3"
    >
      <header class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="m-0 text-base font-semibold">{{ t('activity.tft.board') }}</h2>
          <div class="mt-1 text-xs opacity-65">
            OP.GG · {{ t('activity.tft.scope') }} · {{ board.patch }} · {{ stamp(board.date) }}
          </div>
        </div>
        <NButton size="small" :loading="loading" @click="loadBoard">{{
          t('activity.tft.refresh')
        }}</NButton>
      </header>
      <div v-if="boardError" role="status" class="text-xs text-amber-700 dark:text-amber-300">
        {{ t('activity.tft.offline') }}
      </div>

      <section
        v-if="selected"
        data-testid="tft-detail"
        class="rounded-md border border-solid border-black/12 p-3 dark:border-white/15"
      >
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs opacity-65">{{ t('activity.tft.pinned') }}</div>
            <h3 class="my-1 text-base font-semibold">{{ selected.name }}</h3>
          </div>
          <NButton size="tiny" quaternary @click="pinned = ''">{{
            t('activity.tft.unpin')
          }}</NButton>
        </div>
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
          <span
            >{{ t('activity.tft.avg') }} <strong>{{ selected.avg.toFixed(2) }}</strong></span
          >
          <span
            >{{ t('activity.tft.top') }} <strong>{{ selected.top4 }}%</strong></span
          >
          <span
            >{{ t('activity.tft.win') }} <strong>{{ selected.win }}%</strong></span
          >
          <span v-if="selected.pick !== null"
            >{{ t('activity.tft.pick') }} <strong>{{ selected.pick.toFixed(2) }}</strong></span
          >
        </div>
        <div v-if="selected.plan" class="mt-2 text-xs opacity-75">{{ selected.plan }}</div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <NTag
            v-for="unit in selected.units"
            :key="unit"
            size="small"
            :type="core.includes(unit) ? 'info' : 'default'"
          >
            {{ unit }}
          </NTag>
        </div>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <h4 class="my-1 text-sm font-semibold">{{ t('activity.tft.builds') }}</h4>
            <div class="text-xs opacity-65">{{ t('activity.tft.unitScope') }}</div>
            <div v-for="unit in core" :key="unit" class="mt-2">
              <div class="flex flex-wrap items-center gap-2">
                <strong>{{ unit }}</strong>
                <NButton
                  v-if="metaUnitUrl(unit)"
                  text
                  size="tiny"
                  :loading="pendingUnits.has(unit)"
                  @click="loadBuild(unit)"
                >
                  {{ t('activity.tft.refreshItem') }}
                </NButton>
              </div>
              <template v-if="itemsFor(unit)?.length">
                <div class="mt-0.5 text-sm">{{ itemsFor(unit)!.map(itemLabel).join(' / ') }}</div>
                <div class="text-xs opacity-60">
                  MetaTFT ·
                  {{
                    !updates[unit] && tftUnits[unit]?.guide
                      ? t('activity.tft.proGuide')
                      : t('activity.tft.unitBuild')
                  }}
                  · {{ stamp(updates[unit]?.date ?? bundledBoard.date) }}
                </div>
              </template>
              <div v-else class="text-xs opacity-65">{{ t('activity.tft.noBuild') }}</div>
              <div v-if="itemErrors.has(unit)" role="status" class="text-xs opacity-70">
                {{ t('activity.tft.noUpdate') }}
              </div>
            </div>
            <div v-if="!core.length" class="text-xs opacity-65">
              {{ t('activity.tft.noBuild') }}
            </div>
          </div>
          <div>
            <h4 class="my-1 text-sm font-semibold">{{ t('activity.tft.augments') }}</h4>
            <div class="text-xs opacity-65">{{ t('activity.tft.augmentScope') }}</div>
            <div v-for="aug in augments" :key="aug.name" class="mt-2">
              <strong>{{ aug.name }}</strong>
              <div class="text-xs opacity-75">{{ aug.reason }}</div>
            </div>
            <div v-if="!augments.length" class="mt-2 text-xs opacity-65">
              {{ t('activity.tft.noAugments') }}
            </div>
          </div>
        </div>
        <div class="mt-3 flex flex-wrap gap-3 text-xs">
          <a :href="selected.url" target="_blank" rel="noreferrer">{{
            t('activity.tft.sourceBoard')
          }}</a>
          <a :href="TFT_AUGMENT_URL" target="_blank" rel="noreferrer">{{
            t('activity.tft.sourceAugment')
          }}</a>
          <a
            v-for="unit in core.filter((u) => metaUnitUrl(u))"
            :key="unit"
            :href="
              !updates[unit] && tftUnits[unit]?.guide
                ? 'https://www.metatft.com/pro-comps'
                : metaUnitUrl(unit)!
            "
            target="_blank"
            rel="noreferrer"
            >MetaTFT · {{ unit }}</a
          >
        </div>
      </section>
      <div v-else class="text-xs opacity-70">
        {{ t(pinned ? 'activity.tft.expired' : 'activity.tft.choose') }}
      </div>
      <NInput
        v-model:value="query"
        size="small"
        clearable
        :placeholder="t('activity.tft.search')"
        :aria-label="t('activity.tft.search')"
      />
      <table class="w-full border-collapse text-left text-sm tabular-nums">
        <thead>
          <tr class="text-xs opacity-65">
            <th class="py-1 font-normal">{{ t('activity.tft.comp') }}</th>
            <th class="text-right font-normal">{{ t('activity.tft.avg') }}</th>
            <th class="text-right font-normal">{{ t('activity.tft.top') }}</th>
            <th class="text-right font-normal">{{ t('activity.tft.win') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="comp in filtered"
            :key="comp.name"
            :class="{ 'bg-black/5 dark:bg-white/8': comp.name === pinned }"
            class="border-b border-black/10 dark:border-white/10"
          >
            <td class="py-1 pr-1">
              <NButton
                text
                size="small"
                class="max-w-full"
                :aria-pressed="comp.name === pinned"
                @click="pinned = comp.name"
                >{{ comp.name }}</NButton
              >
            </td>
            <td class="text-right">{{ comp.avg.toFixed(2) }}</td>
            <td class="text-right">{{ comp.top4 }}%</td>
            <td class="text-right">{{ comp.win }}%</td>
          </tr>
        </tbody>
      </table>
      <div v-if="!filtered.length" role="status" class="text-sm opacity-65">
        {{ t('activity.tft.noResults') }}
      </div>
    </section>
  </NScrollbar>
</template>

<script setup lang="ts">
import { useInstance } from '@renderer-shared/shards'
import { AkariIpcRenderer } from '@renderer-shared/shards/ipc'
import {
  bundledBoard,
  carries,
  itemLabel,
  matchingAugments,
  metaUnitUrl,
  TFT_AUGMENT_URL,
  tftBoardSchema,
  tftBuildSchema,
  tftUnits,
  type TftBuild
} from '@shared/tft/catalog'
import { useLocalStorage } from '@vueuse/core'
import { useTranslation } from 'i18next-vue'
import { NButton, NInput, NScrollbar, NTag } from 'naive-ui'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { z } from 'zod'

const { t } = useTranslation()
const ipc = useInstance(AkariIpcRenderer)
const pinned = useLocalStorage('haidou.tft.s19.selected', '')
const lastBoard = useLocalStorage('haidou.tft.s19.board.v1', {})
const cachedItems = useLocalStorage<Record<string, TftBuild>>('haidou.tft.s19.items.v1', {})
const board = computed(() => tftBoardSchema.safeParse(lastBoard.value).data ?? bundledBoard)
const updates = computed(
  () => z.record(z.string(), tftBuildSchema).safeParse(cachedItems.value).data ?? {}
)
const selected = computed(() => board.value.comps.find((c) => c.name === pinned.value))
const core = computed(() => (selected.value ? carries(selected.value) : []))
const augments = computed(() => (selected.value ? matchingAugments(selected.value) : []))
const query = ref('')
const filtered = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return board.value.comps.filter((c) =>
    [c.name, ...c.units].some((s) => s.toLocaleLowerCase().includes(term))
  )
})

const loading = ref(false)
const boardError = ref(false)
const pendingUnits = reactive(new Set<string>())
const itemErrors = reactive(new Set<string>())
const itemsFor = (unit: string) => updates.value[unit]?.items ?? tftUnits[unit]?.items
const stamp = (date: string) =>
  date.length === 10
    ? t('activity.tft.snapshot', { date })
    : t('activity.tft.checked', { date: new Date(date).toLocaleString() })

const loadBoard = async () => {
  if (loading.value) return
  loading.value = true
  boardError.value = false
  try {
    lastBoard.value = tftBoardSchema.parse(await ipc.call('champion-data-main', 'getTftBoard'))
  } catch {
    boardError.value = true
  } finally {
    loading.value = false
  }
}

const loadBuild = async (unit: string) => {
  if (pendingUnits.has(unit)) return
  pendingUnits.add(unit)
  itemErrors.delete(unit)
  try {
    const data = await ipc.call('champion-data-main', 'getTftBuild', unit)
    cachedItems.value = { ...updates.value, [unit]: tftBuildSchema.parse(data) }
  } catch {
    itemErrors.add(unit)
  } finally {
    pendingUnits.delete(unit)
  }
}

const attemptedAt = new Map<string, number>()
watch(
  core,
  async (units, _old, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    for (const unit of units) {
      if (!active) return
      const last = Math.max(
        attemptedAt.get(unit) ?? 0,
        Date.parse(updates.value[unit]?.date ?? '') || 0
      )
      if (metaUnitUrl(unit) && Date.now() - last > 30 * 60_000) {
        attemptedAt.set(unit, Date.now())
        await loadBuild(unit)
      }
    }
  },
  { immediate: true }
)

onMounted(() => {
  if (
    !tftBoardSchema.safeParse(lastBoard.value).success ||
    Date.now() - Date.parse(board.value.date) > 30 * 60_000
  ) {
    void loadBoard()
  }
})
</script>
