import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { verifySources } from './hex-source-replay.mjs'

const augmentId = 1349

// Only the disposable secondary renderer receives this fixture. All statistics, source
// navigation and champion-change handling run through the packaged app normally.
function setSelection(championId, mayhem) {
  const stores = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s
  const client = stores.get('shard:league-client-renderer')
  const preferences = stores.get('shard:champion-data-renderer')
  if (!client || !preferences || preferences.settings.automation.enabled) {
    throw new Error('Expected an isolated profile with automation off')
  }
  if (!championId) {
    client.connectionState = 'disconnected'
    client.gameflow.phase = null
    client.gameflow.session = null
    client.champSelect.session = null
    client.champSelect.currentChampion = null
    return
  }
  const gameMode = mayhem ? 'KIWI' : 'CLASSIC'
  const queue = {
    name: gameMode,
    gameMode,
    type: mayhem ? 'ARAM' : 'RANKED_SOLO_5x5',
    id: mayhem ? 2400 : 420
  }
  client.gameflow.session = {
    map: { gameMode },
    gameData: { gameId: 9191, queue, teamOne: [], teamTwo: [], playerChampionSelections: [] }
  }
  client.champSelect.session = {
    gameId: 9191,
    localPlayerCellId: 0,
    isSpectating: false,
    benchEnabled: mayhem,
    timer: { phase: 'BAN_PICK' },
    myTeam: [{ cellId: 0, championId, championPickIntent: championId, assignedPosition: '' }],
    theirTeam: [],
    actions: [[{ actorCellId: 0, type: 'pick', championId, completed: false }]],
    benchChampions: mayhem ? [{ championId: 245 }] : []
  }
  client.champSelect.currentChampion = championId
  client.connectionState = 'connected'
  client.gameflow.phase = 'ChampSelect'
}

function readRow() {
  const section = document.querySelector('[data-testid="aramhex-recommendations"]')
  const row = [...(section?.querySelectorAll('tbody tr') ?? [])].find((r) =>
    r.innerText.includes('终极唤醒')
  )
  return row?.innerText ?? ''
}

async function possibleRates(exe, profileDir, championId, rule) {
  const file = rule + '.json.gz'
  const bundled = join(
    dirname(resolve(exe)),
    'resources',
    'app.asar.unpacked',
    'resources',
    'hex-assistant',
    file
  )
  const cached = join(profileDir, 'hex-stats', file)
  const buffers = [await readFile(bundled), await readFile(cached).catch(() => null)]
  return buffers.filter(Boolean).map((bytes) => {
    const snapshot = JSON.parse(gunzipSync(bytes))
    const { wins, games } = snapshot.counts[championId][augmentId]
    return { patch: snapshot.patch, rate: ((100 * wins) / games).toFixed(2) + '%', games }
  })
}

export async function verifyChampionSelect({
  main,
  page,
  evaluate,
  until,
  exe,
  profileDir,
  outputDir
}) {
  const entry = '.common-buttons .horizontal-tran-wrapper .common-button-outer'
  await until(() => evaluate(main, `!!document.querySelector('${entry}')`))
  await evaluate(main, `document.querySelector('${entry}').click()`)
  const secondary = await page('secondary-window.html')
  const look = (expression) => evaluate(secondary, expression)
  const waitFor = async (message, test) => {
    try {
      return await until(test)
    } catch (error) {
      const state = await look('({route:location.hash,page:document.body.innerText.slice(0,850)})')
      throw new Error(message + ' ' + JSON.stringify(state), { cause: error })
    }
  }
  const tabs =
    "[...document.querySelectorAll('button[aria-pressed]')].map(b => b.textContent.trim())"
  const tabLabels = await until(async () => {
    const labels = await look(tabs)
    return labels.some((label) => /OP\.GG/i.test(label)) && labels
  })
  assert.ok(
    tabLabels.some((label) => label.includes('101')),
    'Missing 101 in source selector'
  )
  assert.ok(
    tabLabels.some((label) => label.includes('AramHex')),
    'Missing AramHex in source selector'
  )
  await look(
    "[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.includes('AramHex')).click()"
  )
  const meta = await waitFor('AramHex page did not display offline rows.', () =>
    look(
      "location.hash.includes('/champion-data') && !!document.querySelector('[data-testid=aramhex-recommendations] tbody tr') && document.querySelector('[data-testid=aramhex-meta]')?.innerText"
    )
  )
  assert.match(meta, /AramHex/)
  assert.match(meta, /离线查阅/)
  assert.match(meta, /\d+\.\d+.*\d{4}-\d\d-\d\d/)
  const select = (championId, mayhem) =>
    look('(' + setSelection + ')(' + championId + ',' + mayhem + ')')
  const filter = (text) =>
    look(`(() => {
    const field = document.querySelector('[data-testid=aramhex-search] input, input[data-testid=aramhex-search]')
    field.value = ${JSON.stringify(text)}
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const verifyRate = async (championId, rule = 'normal') => {
    const expected = await possibleRates(exe, profileDir, championId, rule)
    await until(() => look("!!document.querySelector('[data-testid=aramhex-search] input')"))
    await filter('终极唤醒')
    return waitFor('Unexpected statistics for ' + championId + ' / ' + rule, async () => {
      const row = (await look('(' + readRow + ')()')).replace(/[,，\s]/g, '')
      const found = expected.find(
        (stat) => row.includes(stat.rate) && row.includes(String(stat.games))
      )
      return found && { championId, ...found }
    })
  }
  const verifyActivity = async () => {
    const root = '[data-testid=activity-augment-sources]'
    const group = (key) => '[data-testid=activity-source-' + key + ']'
    const toggle = (key) => '[data-testid=activity-toggle-' + key + ']'
    const find = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')'
    const tab = (label) =>
      look(
        "[...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent.includes(" +
          JSON.stringify(label) +
          ')).click()'
      )
    const keys = ['aramhex', 'opgg', 'qq101']
    const expanded = (key) => look(find(toggle(key)) + "?.getAttribute('aria-expanded')")
    const waitHero = (id) =>
      waitFor('Activity did not follow champion ' + id, () =>
        look(find(root) + '?.dataset.championId === ' + JSON.stringify(String(id)))
      )
    const rows = () => look(find(group('aramhex')) + '?.querySelector("tbody")?.innerText')
    await tab('进行中')
    await waitHero(1)
    assert.ok(await look("!!document.querySelector('.bench-card')"), 'missing bench in activity')
    for (const key of keys) {
      assert.equal(await expanded(key), 'true', 'Expected expanded ' + key)
      assert.ok(await look('!!' + find(group(key))), 'missing ' + key)
    }
    const annie = await waitFor('Missing Annie recommendations', rows)
    await look(find(toggle('opgg')) + '.click()')
    assert.equal(await expanded('opgg'), 'false')
    assert.equal(await expanded('qq101'), 'true')
    await select(157, true)
    await select(245, true)
    await waitHero(245)
    await waitFor('Activity retained previous champion recommendations', async () => {
      const ekko = await rows()
      return ekko && ekko !== annie
    })
    assert.equal(await expanded('opgg'), 'false', 'Champion swap reset OP.GG disclosure')
    await look(find(toggle('opgg')) + '.click()')
    assert.equal(await expanded('opgg'), 'true')
    const liveSources = process.argv.includes('--verify-online-sources')
      ? await verifySources({ look, until })
      : undefined
    if (liveSources) {
      await waitFor('Activity did not restore all source tables after visiting OP.GG', () =>
        look("document.querySelectorAll('[data-testid^=activity-source-] tbody').length === 3")
      )
      const layout = await look(`(() => {
        const panels = [...document.querySelectorAll('[data-testid^=activity-source-]')]
        const tables = panels.map((panel) => panel.querySelector('tbody')?.getBoundingClientRect())
        return {
          width: document.querySelector('[data-testid=activity-augment-sources]').clientWidth,
          allFitHorizontally: panels.every(panel => panel.scrollWidth <= panel.clientWidth + 1),
          allRowsVisible: tables.every(box => box && box.top >= 0 && box.bottom <= innerHeight + 1)
        }
      })()`)
      assert.ok(layout.allFitHorizontally, 'The overview has a horizontal overflow')
      if (layout.width >= 460) assert.ok(layout.allRowsVisible, 'Source preview rows fall outside the default window')
    }
    if (outputDir) {
      const shot = await secondary('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(outputDir, 'activity-champ-select.png'),
        Buffer.from(shot.data, 'base64')
      )
    }
    return { sources: keys, championSwap: [1, 157, 245], independentDisclosure: true, liveSources }
  }
  const choose = async (selector, option, filterable = false) => {
    const target = JSON.stringify(selector)
    const name = JSON.stringify(option)
    await look(`document.querySelector(${target}).querySelector('.n-base-selection').click()`)
    if (filterable) {
      await look(`(() => {
        const input = document.querySelector(${target}).querySelector('input')
        input.value = ${name}
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
    }
    const optionSelector = `[...document.querySelectorAll('.n-base-select-option')].find(b => b.textContent.trim() === ${name} && b.getClientRects().length)`
    await waitFor('Missing selection option ' + option, () => look('!!' + optionSelector))
    await look(optionSelector + '.click()')
  }
  try {
    await choose('[data-testid=aramhex-champion]', '亚索', true)
    await verifyRate(157)
    const rules = '[data-testid=aramhex-recommendations] label:nth-of-type(2) .n-select'
    await choose(rules, '首次必棱彩')
    const prismatic = await verifyRate(157, 'first-prismatic')
    await choose(rules, '常规海斗')
    await choose('[data-testid=aramhex-champion]', '安妮', true)
    await verifyRate(1)
    await select(157, true)
    const yasuo = await verifyRate(157)
    if (outputDir) {
      await filter('')
      await until(() =>
        look(
          "document.querySelectorAll('[data-testid=aramhex-recommendations] tbody tr').length > 3"
        )
      )
      await mkdir(outputDir, { recursive: true })
      const shot = await secondary('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(outputDir, 'aramhex-champ-select.png'), Buffer.from(shot.data, 'base64'))
    }
    await select(1, true)
    const annie = await verifyRate(1)
    assert.notEqual(annie.games, yasuo.games)
    const activity = await verifyActivity()
    await select(1, false)
    await waitFor(
      'AramHex should be hidden in classic selection.',
      async () => !(await look(tabs)).some((label) => label.includes('AramHex'))
    )
    return {
      sources: tabLabels,
      offlineBrowse: true,
      prismatic,
      selected: [yasuo, annie],
      activity,
      hiddenInClassic: true
    }
  } finally {
    await select(0, false)
  }
}
