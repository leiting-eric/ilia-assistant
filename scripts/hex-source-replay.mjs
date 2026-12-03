import assert from 'node:assert/strict'

// Compare the packaged renderer with the two public, champion-specific provider responses.
// The caller supplies the secondary window of the disposable offline smoke instance.
async function publicJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error(url + ' returned HTTP ' + response.status)
  return response.json()
}

function readActivity(source) {
  const panel = document.querySelector('[data-testid="activity-source-' + source + '"]')
  const table = panel?.querySelector('table')
  if (!table?.getClientRects().length) return null
  return [...table.querySelectorAll('tbody tr')].map((row) => ({
    id: Number(row.dataset.augmentId),
    name: row.cells[0].innerText.trim(),
    metrics: [...row.cells].slice(1).map((cell) => cell.innerText.trim())
  }))
}

function selectTab(label) {
  const button = [...document.querySelectorAll('button[aria-pressed]')].find((element) =>
    element.textContent.includes(label)
  )
  if (!button) throw new Error('Missing source tab ' + label)
  button.click()
}

function readAdvanced(name) {
  const checkbox = [...document.querySelectorAll('[role=checkbox]')].find(
    (box) => box.getClientRects().length && box.textContent.includes('显示进阶数据')
  )
  if (!checkbox) return null
  const section = checkbox.closest('section')
  const label = [...section.querySelectorAll('span')].find(
    (node) => node.textContent.trim() === name
  )
  let row = label
  while (row && row !== section && !/欢迎度|热度/.test(row.innerText)) row = row.parentElement
  return {
    checked: checkbox.getAttribute('aria-checked'),
    row: row && row !== section ? row.innerText : ''
  }
}

export async function verifySources({ look, until }) {
  const evaluate = (fn, value) => look('(' + fn + ')(' + JSON.stringify(value) + ')')
  const championId = Number(
    await look(
      "document.querySelector('[data-testid=activity-augment-sources]')?.dataset.championId"
    )
  )
  assert.ok(championId > 0, 'Expected a selected champion in the disposable activity window')
  const [opgg, tencent] = await Promise.all([
    publicJson(
      'https://lol-api-champion.op.gg/api/contents/stats/champions/' + championId + '/aram-augments'
    ),
    publicJson(
      'https://mlol.qt.qq.com/go/battle_info/odp_proxy/fuwen_hero_rank?championid=' + championId
    )
  ])
  assert.equal(tencent.code, 0)
  const qq101Data = JSON.parse(tencent.data.result)
  const opggRows = opgg.data.toSorted((a, b) => (a.tier ?? Infinity) - (b.tier ?? Infinity))
  const allRarities = qq101Data.augment_json_irank
    .split('&')
    .find((group) => group.startsWith('255:'))
  assert.ok(allRarities, 'No all-rarity Tencent data for champion ' + championId)
  const qqRows = allRarities
    .slice(4)
    .split('#')
    .map((row) => row.split('|'))
    .filter((row) => Number(row[1]) === championId)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
  const expected = {
    opgg: opggRows.slice(0, 3).map((row) => ({
      id: row.id,
      metrics: [
        'SABCDEF'[row.tier] ?? '暂无',
        String(row.performance ?? '暂无'),
        String(row.popular ?? '暂无')
      ]
    })),
    qq101: qqRows.slice(0, 3).map(([, , augment, , ratio, grade]) => ({
      id: Number(augment),
      metrics: [grade || '暂无', ratio?.trim() ? (Number(ratio) * 100).toFixed(2) + '%' : '暂无']
    }))
  }
  const activity = {}
  for (const source of ['opgg', 'qq101']) {
    assert.equal(expected[source].length, 3, 'Insufficient public ' + source + ' data')
    try {
      activity[source] = await until(async () => {
        const rows = await evaluate(readActivity, source)
        return rows?.length && rows
      })
    } catch (error) {
      const panel = await look(
        'document.querySelector("[data-testid=activity-source-' + source + ']")?.innerText'
      )
      throw new Error('No ' + source + ' activity rows for champion ' + championId + ': ' + panel, {
        cause: error
      })
    }
    assert.deepEqual(
      activity[source].map(({ id, metrics }) => ({ id, metrics })),
      expected[source],
      source
    )
  }
  const top = activity.opgg[0]
  await evaluate(selectTab, 'OP.GG')
  try {
    const currentTab = "document.querySelector('button[role=tab]:has([aria-label=当前对局])')"
    await until(() => look('!!' + currentTab))
    await look(currentTab + '.click()')
    const advanced = await until(() => evaluate(readAdvanced, top.name))
    assert.equal(advanced.checked, 'true', 'OP.GG advanced statistics must be checked by default')
    const [, performance, popular] = top.metrics
    assert.ok(advanced.row.includes(top.name), 'Expected the same augment on the standalone page')
    assert.equal(advanced.row.match(/(?:强度|表现分)\s*([\d.-]+)/)?.[1], performance, advanced.row)
    assert.equal(advanced.row.match(/(?:欢迎度|热度)\s*([\d.-]+)/)?.[1], popular, advanced.row)
    return { championId, tencentDate: qq101Data.dtstatdate, activity, advancedChecked: true }
  } finally {
    await evaluate(selectTab, '进行中')
    await until(() => look("!!document.querySelector('[data-testid=activity-augment-sources]')"))
  }
}
