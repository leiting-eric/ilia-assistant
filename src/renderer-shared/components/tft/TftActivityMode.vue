<template>
  <div class="flex h-full min-h-0 min-w-0 flex-col">
    <div
      class="flex shrink-0 items-center gap-2 border-b border-black/10 px-3 py-1.5 dark:border-white/12"
    >
      <NButtonGroup size="tiny" :aria-label="t('activity.tft.mode')">
        <NButton
          :type="!showTft ? 'primary' : 'default'"
          :aria-pressed="!showTft"
          @click="manual = 'league'"
          >{{ t('activity.tft.league') }}</NButton
        >
        <NButton
          data-testid="tft-mode"
          :type="showTft ? 'primary' : 'default'"
          :aria-pressed="showTft"
          @click="manual = 'tft'"
          >{{ t('activity.tft.title') }}</NButton
        >
      </NButtonGroup>
    </div>
    <TftBoardView v-if="showTft" class="min-h-0 flex-1" />
    <slot v-else />
  </div>
</template>
<script setup lang="ts">
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { isTftQueue } from '@shared/tft/catalog'
import { useTranslation } from 'i18next-vue'
import { NButton, NButtonGroup } from 'naive-ui'
import { computed, ref, watch } from 'vue'

import TftBoardView from './TftBoardView.vue'

const { t } = useTranslation()
const client = useLeagueClientStore()
const manual = ref<'league' | 'tft' | null>(null)
const detected = computed(() => {
  const session = client.gameflow.session
  return isTftQueue(
    session?.gameData?.queue?.gameMode,
    session?.gameData?.queue?.id,
    session?.map?.gameMode
  )
})
const showTft = computed(() => (manual.value ? manual.value === 'tft' : detected.value))
watch(detected, () => {
  manual.value = null
})
</script>
