<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { HEX_SHORTCUT_KEYS } from '@shared/hex-assistant/overlay'
import type {
  HexOverlayAction,
  HexOverlayBridge,
  HexOverlayState
} from '@shared/hex-assistant/overlay'
import { opggAugmentGrade } from '@shared/hex-assistant/stats'

const bridge = (window as unknown as { hexOverlay: HexOverlayBridge }).hexOverlay
const state = shallowRef<HexOverlayState>()
const root = ref<HTMLElement>()
const board = ref(false)
const settings = ref(false)
const details = ref(false)
const editingKeys = ref(false)
const search = ref('')
const failure = ref('')
let unsubscribe: (() => void) | undefined
let size: ResizeObserver | undefined
const action = async (command: HexOverlayAction) => {
  try {
    await bridge.act(command)
  } catch {
    failure.value = '操作失败，请从主窗口重新打开浮窗'
  }
}
const changed = (value: HexOverlayState) => {
  state.value = value
}
onMounted(async () => {
  try {
    unsubscribe = bridge.subscribe(changed)
    changed(await bridge.read())
    if (state.value?.preview) {
      board.value = true
      settings.value = true
    }
    size = new ResizeObserver(() => {
      if (root.value) void action({ type: 'height', pixels: root.value.scrollHeight + 2 })
    })
    if (root.value) size.observe(root.value)
  } catch {
    failure.value = '浮窗数据加载失败，请重新打开'
  }
})
onBeforeUnmount(() => {
  unsubscribe?.()
  size?.disconnect()
})
watch(
  () => state.value?.preview,
  (value, old) => {
    if (old === true && value === false) {
      board.value = false
      settings.value = false
    }
  }
)
watch(
  () => state.value?.locked,
  (locked) => {
    if (locked) {
      board.value = false
      settings.value = false
      details.value = false
      editingKeys.value = false
    }
  }
)
const historyAvailable = computed(() => {
  const s = state.value
  return !!(s && !s.preview && s.hero && s.view.patch && !s.view.applicable)
})
const showingHistory = computed(() => historyAvailable.value && state.value?.historical)
const rateLabel = computed(() => (showingHistory.value ? '历史持有胜率' : '持有胜率'))
const rateNote = computed(() => {
  const s = state.value
  if (!s || s.preview) return ''
  if (!s.hero) return '等待识别英雄，可在设置中选择英雄'
  if (!s.view.patch) return '所选规则暂无胜率快照'
  if (!s.view.applicable) {
    const reason = s.patch ? '游戏 ' + s.patch : '游戏版本待确认'
    return reason + (showingHistory.value ? ' · 历史胜率 ' : ' · 可查历史胜率 ') + s.view.patch
  }
  if (!s.view.rows.some((row) => row.winRate !== null))
    return '当前快照暂无该英雄可用的持有胜率样本'
  return ''
})
const setShortcut = (target: 'hide' | 'edit', event: Event) => {
  const select = event.target as HTMLSelectElement
  const key = select.value
  if (state.value) select.value = state.value.shortcutKeys[target]
  void action({ type: 'shortcut', target, key })
}
const heroName = computed(
  () => state.value?.champions.find((h) => h.id === state.value?.hero)?.name ?? '待识别英雄'
)
const rows = computed(() => new Map(state.value?.view.rows.map((row) => [row.id, row])))
const names = computed(() => new Map(state.value?.catalog.map((item) => [item.id, item.name])))
const slots = computed(() =>
  (state.value?.slots ?? []).map((id) => ({
    id,
    name: id === null ? '未识别' : (names.value.get(id) ?? '#' + id),
    row: id === null ? undefined : rows.value.get(id)
  }))
)
const listed = computed(() =>
  (state.value?.view.rows ?? []).filter(
    (row) =>
      !search.value ||
      row.name.includes(search.value.trim()) ||
      String(row.id) === search.value.trim()
  )
)
const rate = (value?: number | null) => (value == null ? '暂无' : (value * 100).toFixed(2) + '%')
const number = (value?: number | null) => (value == null ? '暂无' : value.toLocaleString('zh-CN'))
const chooseSlot = (event: Event, index: number) => {
  const input = event.target as HTMLInputElement
  const text = input.value.trim()
  const id = state.value?.catalog.find((a) => a.name === text || String(a.id) === text)?.id
  if (text && !id) {
    input.setCustomValidity('请选择目录中的海克斯名称或输入其编号')
    input.reportValidity()
    return
  }
  input.setCustomValidity('')
  void action({ type: 'slot', index, id: id ?? null })
}
const setHero = (event: Event) =>
  void action({ type: 'hero', id: Number((event.target as HTMLSelectElement).value) })
const setRule = (event: Event) =>
  void action({
    type: 'rule',
    rule:
      (event.target as HTMLSelectElement).value === 'first-prismatic' ? 'first-prismatic' : 'normal'
  })
</script>

<template>
  <main ref="root" :class="{ compact: state?.locked && !state.preview }">
    <div v-if="failure" role="alert">{{ failure }}</div>
    <template v-if="state">
      <header>
        <div class="brand">
          <b>海斗助手</b><span class="hero">{{ heroName }}</span>
        </div>
        <span class="mode">{{
          state.preview ? '离线查阅' : state.manual ? '手动选卡' : '画面识别'
        }}</span>
        <nav v-if="!state.locked">
          <button @click="board = !board" :aria-expanded="board">英雄榜</button>
          <button @click="settings = !settings" :aria-expanded="settings">设置</button>
          <button
            @click="action({ type: 'lock' })"
            :title="
              state.shortcuts.edit
                ? state.shortcutKeys.edit + ' 切换鼠标穿透'
                : '可从主窗口点「海斗浮窗」恢复交互'
            "
          >
            穿透
          </button>
          <button
            @click="action({ type: 'hide' })"
            :title="state.shortcuts.hide ? state.shortcutKeys.hide + ' 恢复' : '从主窗口恢复'"
          >
            隐藏
          </button>
        </nav>
        <span v-else class="muted">
          {{ state.shortcuts.edit ? state.shortcutKeys.edit + ' 交互' : '主窗口可恢复交互' }}
          <span v-if="state.shortcuts.hide"> · {{ state.shortcutKeys.hide }} 隐藏</span>
        </span>
      </header>

      <div class="settings" v-if="settings && !state.locked">
        <label
          >英雄
          <select :value="state.hero" @change="setHero">
            <option v-if="!state.hero" :value="0">手动选择</option>
            <option v-for="h in state.champions" :key="h.id" :value="h.id">{{ h.name }}</option>
          </select></label
        >
        <label
          >规则
          <select :value="state.rule" @change="setRule">
            <option value="normal">常规海斗</option>
            <option value="first-prismatic">首次必棱彩</option>
          </select></label
        >
        <button v-if="!state.preview" @click="action({ type: 'manual' })">
          {{ state.manual ? '恢复识别' : '手动选卡' }}
        </button>
        <button
          v-if="state.manual"
          @click="action({ type: 'slotCount', count: state.slots.length === 3 ? 4 : 3 })"
        >
          {{ state.slots.length }} 个卡位 ▾
        </button>
        <button @click="editingKeys = !editingKeys" :aria-expanded="editingKeys">快捷键设置</button>
        <button @click="action({ type: 'resetPosition' })">复位</button>
        <button @click="details = !details">{{ details ? '收起来源' : '统计来源' }}</button>
      </div>
      <div class="settings key-settings" v-if="settings && editingKeys && !state.locked">
        <div v-for="target in ['hide', 'edit'] as const" :key="target">
          <label>
            {{ target === 'hide' ? '显示 / 隐藏' : '交互 / 穿透' }}
            <select
              :aria-label="target === 'hide' ? '显隐快捷键' : '交互快捷键'"
              :value="state.shortcutKeys[target]"
              @change="setShortcut(target, $event)"
            >
              <option v-for="key in HEX_SHORTCUT_KEYS" :key="key" :value="key">{{ key }}</option>
            </select>
            <small>{{ state.shortcuts[target] ? '已注册' : '未注册' }}</small>
          </label>
          <button
            v-if="!state.shortcuts[target]"
            @click="action({ type: 'shortcut', target, key: state.shortcutKeys[target] })"
          >
            重试注册
          </button>
        </div>
      </div>
      <div v-if="settings && !state.locked && state.shortcutMessage" role="status" class="notice">
        {{ state.shortcutMessage }}
      </div>
      <div v-if="!state.locked && (!state.shortcuts.hide || !state.shortcuts.edit)" class="notice">
        {{
          [!state.shortcuts.hide && '显隐', !state.shortcuts.edit && '交互']
            .filter(Boolean)
            .join('、')
        }}快捷键未注册。可在设置中换键，或从主窗口点「海斗浮窗」恢复交互。
      </div>
      <div class="data-note" v-if="settings || board">
        AramHex 国服 · {{ state.rule === 'normal' ? '常规海斗' : '首次必棱彩' }} · 快照
        {{ state.view.patch || '暂无' }} · {{ state.view.date || '日期未知' }}
      </div>
      <div class="notice" v-if="rateNote">
        {{ rateNote }}
        <button v-if="historyAvailable && !state.locked" @click="action({ type: 'history' })">
          {{ showingHistory ? '收起历史胜率' : '查看历史胜率' }}
        </button>
      </div>
      <section
        v-if="slots.length"
        class="cards"
        :style="{ gridTemplateColumns: 'repeat(' + slots.length + ', minmax(0,1fr))' }"
        aria-label="当前候选"
      >
        <article
          v-for="(card, i) in slots"
          :key="i"
          :class="{ best: state.best !== null && state.best === card.id }"
        >
          <div class="card-title">
            <strong :title="card.name">{{ card.name }}</strong><small
              v-if="state.best !== null && state.best === card.id"
              >本屏胜率最高</small
            >
          </div>
          <dl class="source-metrics">
            <div data-source="aramhex">
              <dt>AramHex</dt>
              <dd>
                <span
                  class="metric-label"
                  :aria-label="rateLabel"
                  :class="{ 'stack-on-narrow': showingHistory && card.row?.lowSample }"
                >
                  <span v-if="showingHistory">历史</span
                  ><span><span class="holding">持有</span>胜率</span>
                </span>
                <b class="win">{{ rate(card.row?.winRate) }}</b>
                <small v-if="card.row?.lowSample" class="low-sample">低样本</small>
              </dd>
            </div>
            <div data-source="opgg">
              <dt>OP.GG</dt>
              <dd class="opgg-metrics">
                <span
                  ><span class="metric-label">强度</span>
                  <b>{{ opggAugmentGrade(card.row?.opggTier) ?? '暂无' }}</b></span
                >
                <span
                  ><span class="metric-label">表现分</span>
                  <b>{{ card.row?.opggPerformance ?? '暂无' }}</b></span
                >
                <span
                  ><span class="metric-label">热度</span>
                  <b>{{ card.row?.opggPopular ?? '暂无' }}</b></span
                >
              </dd>
            </div>
            <div data-source="tencent">
              <dt>腾讯101</dt>
              <dd>
                <span class="metric-label">选取率</span><b>{{ rate(card.row?.pickRate) }}</b>
                <span v-if="card.row?.grade" class="tencent-grade">{{ card.row.grade }}级</span>
                <span v-else class="tencent-grade stack-on-narrow" aria-label="评级暂无"
                  ><span>评级</span><span>暂无</span></span
                >
              </dd>
            </div>
          </dl>
          <div v-if="details" class="sample">
            <div>
              AramHex · 胜场 {{ number(card.row?.wins) }} · 持有人次 {{ number(card.row?.games) }}
            </div>
            <div>腾讯101 · {{ card.row?.tencentDate || '日期未知' }}</div>
          </div>
          <input
            v-if="state.manual && !state.locked"
            :key="card.id ?? 'empty'"
            :aria-label="'卡位 ' + (i + 1)"
            list="hex-names"
            :value="card.id === null ? '' : card.name"
            placeholder="搜索卡名或编号"
            @input="($event.target as HTMLInputElement).setCustomValidity('')"
            @change="chooseSlot($event, i)"
          />
        </article>
      </section>
      <div class="empty" v-else>
        {{ state.visionStatus === 'unavailable' ? 'OCR 暂不可用' : '等待海克斯候选出现'
        }}<span v-if="state.visionMessage"> · {{ state.visionMessage }}</span>
      </div>
      <datalist id="hex-names">
        <option v-for="a in state.catalog" :key="a.id" :value="a.name">{{ a.id }}</option>
      </datalist>
      <section v-if="board" class="board">
        <div class="board-title">
          <b>{{ heroName }} · 海克斯榜</b
          ><input v-model="search" aria-label="搜索英雄海克斯榜" placeholder="搜索海克斯" />
        </div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>海克斯</th>
                <th>AramHex {{ rateLabel }}</th>
                <th>持有人次</th>
                <th>OP.GG 强度</th>
                <th>表现分</th>
                <th>热度</th>
                <th>腾讯101 选取率</th>
                <th>腾讯评级</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in listed" :key="row.id">
                <td>{{ row.name }}</td>
                <td>{{ rate(row.winRate) }}</td>
                <td>{{ number(row.games) }}<small v-if="row.lowSample"> 低样本</small></td>
                <td>{{ opggAugmentGrade(row.opggTier) ?? '暂无' }}</td>
                <td>{{ row.opggPerformance ?? '暂无' }}</td>
                <td>{{ row.opggPopular ?? '暂无' }}</td>
                <td :title="row.tencentDate ?? ''">{{ rate(row.pickRate) }}</td>
                <td>{{ row.grade ?? '暂无' }}</td>
              </tr>
            </tbody>
          </table>
          <div v-if="!listed.length" class="empty">当前条件下暂无数据</div>
        </div>
      </section>
      <footer v-if="settings || details || board">
        持有胜率 · AramHex 国服（CC BY-NC 4.0）　强度 · OP.GG　选取率与评级 · 腾讯101
        <span v-if="details"
          ><br />AramHex 持有胜率按结算胜场数除以持有人次计算。腾讯选取率的统计分母未公开。 OP.GG
          热度为来源指标，地区与补丁未知。<span v-if="state.view.opggFetchedAt">
            OP.GG 最近读取 {{ state.view.opggFetchedAt }}</span
          ></span
        >
      </footer>
    </template>
  </main>
</template>

<style scoped>
* {
  box-sizing: border-box;
}
main {
  font:
    13px/1.45 'Microsoft YaHei UI',
    sans-serif;
  color: #ecf4ff;
  background: #121c29f2;
  border: 1px solid #496077;
  border-radius: 9px;
  overflow: hidden;
}
header,
.settings,
.board-title,
.brand,
nav,
.data-note {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  padding: 6px 12px;
  background: #172536;
  -webkit-app-region: drag;
  min-height: 34px;
}
.brand b {
  color: #85e1d4;
  letter-spacing: 0.06em;
}
.hero {
  font-weight: 600;
}
.mode,
.muted,
.data-note,
.sample,
footer {
  color: #b2c0d0;
  font-size: 11px;
}
.mode {
  margin-right: auto;
}
nav,
button,
input,
select {
  -webkit-app-region: no-drag;
}
button,
input,
select {
  font: inherit;
  color: inherit;
  background: #1d2e41;
  border: 1px solid #536677;
  border-radius: 4px;
  padding: 3px 7px;
}
button {
  cursor: pointer;
}
button:hover {
  border-color: #85e1d4;
}
.settings {
  flex-wrap: wrap;
  padding: 7px 12px;
}
.data-note {
  padding: 3px 12px;
}
.notice {
  padding: 3px 12px;
  color: #f2ce95;
  font-size: 12px;
}
.key-settings small {
  margin-left: 3px;
}
.cards {
  display: grid;
  gap: 6px;
  padding: 5px 7px;
}
.cards article {
  padding: 7px 11px;
  background: #192737;
  border: 1px solid #384b60;
  border-radius: 5px;
  min-width: 0;
  container-type: inline-size;
}
.cards .best {
  border-color: #70d3bb;
}
.card-title {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 23px;
}
.card-title strong {
  overflow-wrap: anywhere;
}
.card-title small,
.win {
  color: #92edcf;
}
.card-title small {
  font-size: 10px;
  flex-shrink: 0;
}
.source-metrics {
  margin: 5px 0;
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  column-gap: 8px;
  row-gap: 2px;
  font-family: Arial, 'Microsoft YaHei UI', sans-serif;
}
.source-metrics > div {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: baseline;
}
.source-metrics dt {
  color: #deebf6;
  font-weight: 600;
}
.source-metrics dd {
  margin: 0;
  display: flex;
  gap: 4px;
  align-items: baseline;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.source-metrics .metric-label,
.tencent-grade {
  color: #b6c4d3;
}
.source-metrics dd.opgg-metrics {
  flex-wrap: wrap;
  gap: 0 6px;
}
.low-sample,
.tencent-grade {
  font-size: 0.9em;
}
.low-sample {
  color: #f2ce95;
}
.tencent-grade {
  border-left: 1px solid #536677;
  padding-left: 4px;
}
.sample {
  border-top: 1px solid #384b60;
  margin-top: 5px;
  padding-top: 4px;
}
.win {
  font-weight: 700;
}
.cards input {
  width: 100%;
  margin-top: 5px;
}
.compact header {
  min-height: 23px;
  padding: 2px 9px;
}
.compact .cards {
  gap: 4px;
  padding: 2px 5px 4px;
}
.compact article {
  padding: 2px 7px;
}
.compact .card-title {
  min-height: 17px;
}
.compact .card-title strong {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.compact .source-metrics {
  row-gap: 0;
  margin: 2px 0;
  font-size: 12px;
}
@container (max-width: 180px) {
  .source-metrics,
  .compact .source-metrics {
    font-size: 11px;
    column-gap: 3px;
  }
  .source-metrics .holding {
    display: none;
  }
  .source-metrics > div {
    min-height: 21px;
    align-items: center;
  }
  .source-metrics dd {
    gap: 2px;
  }
  .tencent-grade {
    padding-left: 2px;
  }
  .stack-on-narrow {
    display: inline-flex;
    flex-direction: column;
    align-self: center;
    font-size: 10px;
    line-height: 1;
    text-align: center;
  }
}
@media (max-width: 745px) {
  .cards article {
    padding-inline: 4px;
  }
}
.board {
  padding: 4px 10px;
}
.board-title {
  justify-content: space-between;
  margin-bottom: 5px;
}
.scroll {
  max-height: 170px;
  overflow: auto;
}
.scroll table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.scroll th {
  position: sticky;
  top: 0;
  background: #25364a;
}
.scroll th,
.scroll td {
  text-align: right;
  padding: 3px 7px;
  white-space: nowrap;
}
.scroll th:first-child,
.scroll td:first-child {
  text-align: left;
}
.scroll td {
  border-bottom: 1px solid #334152;
}
.scroll small,
.sample span {
  color: #e3bd85;
}
.empty,
footer {
  padding: 5px 12px;
}
footer {
  border-top: 1px solid #34465a;
}
</style>
