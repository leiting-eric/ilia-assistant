<template>
  <NScrollbar class="box-border px-3 py-2">
    <div class="flex flex-col gap-6">
      <ChampionBenchPanel />
      <ActivityAugmentSources v-if="isMayhem" />
      <ChampSelectActions />
      <AutomationPlan />
      <SkinSelectionMini />
      <ChampSelectOperations />
    </div>
  </NScrollbar>
</template>

<script setup lang="ts">
import {
  AutomationPlan,
  ChampSelectActions,
  ChampSelectOperations,
  SkinSelectionMini
} from '@renderer-shared/components/champ-select-assistant'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { isMayhemSession } from '@shared/hex-assistant/is-mayhem-session'
import { NScrollbar } from 'naive-ui'
import { computed } from 'vue'

import ActivityAugmentSources from './ActivityAugmentSources.vue'
import ChampionBenchPanel from './champion-bench/ChampionBenchPanel.vue'

const client = useLeagueClientStore()
const isMayhem = computed(
  () =>
    client.isConnected &&
    client.gameflow.phase === 'ChampSelect' &&
    isMayhemSession(client.gameflow.session)
)
</script>
