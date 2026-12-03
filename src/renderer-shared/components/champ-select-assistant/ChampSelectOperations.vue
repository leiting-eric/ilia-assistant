<template>
  <SettingsSection v-if="!isCustomGame" :title="t('activity.champSelect.operations.title')">
    <SettingsRow :label="t('activity.champSelect.operations.dodge.label')">
      <NButton size="small" type="warning" secondary :loading="pending" @click="exitChampSelect">
        {{ t('toolkit.client.gameClient.exitSelectButton') }}
      </NButton>
    </SettingsRow>

    <SettingsRow :label="t('activity.champSelect.operations.temporarilyDisabled.label')">
      <NSwitch
        :value="as2.temporarilyDisabled"
        @update:value="(val) => as.setTemporarilyDisabled(val)"
        size="small"
      />
    </SettingsRow>
  </SettingsSection>
</template>

<script setup lang="ts">
import SettingsRow from '@renderer-shared/components/settings-navigation/SettingsRow.vue'
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import { useInstance } from '@renderer-shared/shards'
import { AutoSelectRenderer } from '@renderer-shared/shards/auto-select'
import { useAutoSelectStore } from '@renderer-shared/shards/auto-select/store'
import { AkariIpcRenderer } from '@renderer-shared/shards/ipc'
import { GAME_CLIENT_MAIN_NAMESPACE } from '@renderer-shared/shards/game-client/context'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useTranslation } from 'i18next-vue'
import { NButton, NSwitch, useMessage } from 'naive-ui'
import { computed, ref } from 'vue'

const { t } = useTranslation()

const lcs = useLeagueClientStore()
const as2 = useAutoSelectStore()

const as = useInstance(AutoSelectRenderer)
const ipc = useInstance(AkariIpcRenderer)
const message = useMessage()

const isCustomGame = computed(() => {
  if (!lcs.gameflow.session) {
    return false
  }

  return lcs.gameflow.session.gameData.isCustomGame
})

const pending = ref(false)

const exitChampSelect = async () => {
  if (pending.value) return
  pending.value = true
  try {
    const sent = await ipc.call<boolean>(GAME_CLIENT_MAIN_NAMESPACE, 'dodgeChampSelect')
    if (!sent) message.warning(t('toolkit.client.gameClient.exitUnavailable'))
  } catch {
    message.error(t('toolkit.client.gameClient.exitFailed'))
  } finally {
    pending.value = false
  }
}
</script>
