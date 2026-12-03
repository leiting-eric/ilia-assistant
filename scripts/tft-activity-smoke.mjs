import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function verifyTftActivity({ main, page, evaluate, until, outputDir }) {
  const entry = '.common-buttons .horizontal-tran-wrapper .common-button-outer'
  await until(() => evaluate(main, `!!document.querySelector('${entry}')`))
  await evaluate(main, `document.querySelector('${entry}').click()`)
  const secondary = await page('secondary-window.html')
  const look = (code) => evaluate(secondary, code)
  const click = async (session, selector) => {
    const element = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await until(() => evaluate(session, '!!' + element))
    await evaluate(session, element + '.click()')
  }
  const button = (label, scope = 'document') =>
    '[' +
    '...' +
    scope +
    ".querySelectorAll('button')].find(b => b.textContent.trim() === " +
    JSON.stringify(label) +
    ')'
  const choose = async (label) => {
    const target = button(label)
    await until(() => look('!!' + target))
    await look(target + '.click()')
  }
  const detail = "document.querySelector('[data-testid=tft-detail]')?.innerText"
  const has = (session, label) =>
    until(() => evaluate(session, '(' + detail + ')?.includes(' + JSON.stringify(label) + ')'))
  const filter = async (value) => {
    await look(`(() => {
      const input = document.querySelector('[data-testid=tft-board] input')
      input.value = ${JSON.stringify(value)}
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }
  await choose('进行中')
  await click(secondary, '[data-testid=tft-mode]')
  const count = await until(() =>
    look("document.querySelectorAll('[data-testid=tft-board] tbody tr').length")
  )
  assert.equal(count, 16)
  await filter('薇恩')
  const rows = await look("document.querySelector('[data-testid=tft-board] tbody').innerText")
  assert.match(rows, /花式射手 薇恩/)
  assert.doesNotMatch(rows, /编舞师 阿狸/)
  await choose('花式射手 薇恩')
  for (const label of ['玻璃大炮', '鬼索的狂暴之刃', '63.63%', '14.78%', '0.19']) {
    await has(secondary, label)
  }
  await filter('')
  await choose('编舞师 阿狸/拉露恩')
  for (const label of [
    '舞蹈派对',
    '编舞师之环',
    '朔极之矛',
    'MetaTFT · 阿狸',
    'MetaTFT · 拉露恩'
  ]) {
    await has(secondary, label)
  }
  await choose('英雄联盟')
  await click(secondary, '[data-testid=tft-mode]')
  await has(secondary, '编舞师 阿狸/拉露恩')
  await evaluate(
    main,
    "document.querySelector('#app').__vue_app__.config.globalProperties.$router.push({ name: 'ongoing-game' })"
  )
  await click(main, '[data-testid=tft-mode]')
  await has(main, '编舞师 阿狸/拉露恩')
  if (outputDir) {
    await mkdir(outputDir, { recursive: true })
    const shot = await main('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(outputDir, 'tft-board.png'), Buffer.from(shot.data, 'base64'))
  }
  await choose('取消固定')
  await until(() => look('!(' + detail + ')'))
  return {
    offlineComps: count,
    search: true,
    pinAndUnpin: true,
    multiCarryBuilds: true,
    augmentMatches: true,
    sharedPin: true
  }
}
