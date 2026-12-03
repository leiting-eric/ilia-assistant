import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// Exercise the shipped Vue bundle in a fresh renderer document. Only this document
// receives the in-memory bridge; the real preview and native shortcuts stay untouched.
async function renderScenarios(captureCount = 0) {
  const preview = await window.hexOverlay.read()
  const catalog = new Set(preview.catalog.map((augment) => augment.id))
  const eligible = preview.view.rows.filter((row) => row.winRate !== null && catalog.has(row.id))
  if (captureCount) {
    const completeness = (row) =>
      Number(row.opggTier != null) + Number(row.grade != null) + Number(row.pickRate != null)
    eligible.sort(
      (a, b) => completeness(b) - completeness(a) || Number(b.id === 1349) - Number(a.id === 1349)
    )
  }
  const samples = eligible.slice(0, 4)
  const check = (condition, message) => {
    if (!condition) throw new Error('Overlay replay: ' + message)
  }
  check(
    samples.length === 4 && preview.view.patch,
    'expected four real rates from the packaged snapshot'
  )
  const frame = document.createElement('iframe')
  frame.id = 'hex-cards-replay'
  // 1280 x 720 game client in DIP, including a 1920 x 1080 client at 150% scaling.
  // The native placement tests independently check the window against the screenshot buttons.
  Object.assign(frame.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    border: '0',
    background: '#101925',
    zIndex: '2147483647',
    pointerEvents: 'none',
    width: '734px',
    height: '238px'
  })
  document.body.append(frame)
  let keepForScreenshot = false
  try {
    const doc = frame.contentDocument
    const win = frame.contentWindow
    doc.documentElement.lang = document.documentElement.lang
    doc.body.style.cssText = document.body.style.cssText
    const mount = doc.createElement('div')
    mount.id = 'app'
    doc.body.append(mount)
    const ids = samples.map((row) => row.id)
    const keys = { hide: 'Ctrl+Shift+F7', edit: 'Ctrl+Shift+F8' }
    let live = {
      ...preview,
      preview: false,
      manual: false,
      locked: true,
      historical: false,
      slots: ids.slice(0, 3),
      best: null,
      patch: preview.view.patch,
      shortcuts: { hide: true, edit: true },
      shortcutKeys: keys,
      shortcutMessage: '',
      visionStatus: 'reading',
      view: { ...preview.view, applicable: true }
    }
    let subscriber
    const update = (changes) => {
      live = { ...live, ...changes }
      subscriber(live)
    }
    const historyView = { ...preview.view, applicable: false }
    const hiddenView = {
      ...historyView,
      rows: historyView.rows.map((row) => ({
        ...row,
        winRate: null,
        wins: null,
        games: null,
        ranked: false
      }))
    }
    const actions = []
    win.hexOverlay = {
      read: async () => live,
      subscribe: (callback) => {
        subscriber = callback
        return () => {
          subscriber = undefined
        }
      },
      act: async (command) => {
        if (command.type === 'height') return
        actions.push(command.type)
        if (command.type === 'history')
          update({
            historical: !live.historical,
            view: live.historical ? hiddenView : historyView
          })
      }
    }
    const assets = [
      ...document.querySelectorAll('script[type=module][src], link[rel=stylesheet][href]')
    ]
    check(
      assets.some((asset) => asset.tagName === 'SCRIPT') &&
        assets.some((asset) => asset.tagName === 'LINK'),
      'packaged module and stylesheet missing'
    )
    await Promise.all(
      assets.map(
        (original) =>
          new Promise((resolve, reject) => {
            const copy = doc.createElement(original.tagName)
            copy.crossOrigin = original.crossOrigin
            if (original.tagName === 'SCRIPT') {
              copy.type = 'module'
              copy.src = original.src
            } else {
              copy.rel = 'stylesheet'
              copy.href = original.href
            }
            copy.onload = resolve
            copy.onerror = () =>
              reject(new Error('Overlay replay: asset did not load ' + (copy.src || copy.href)))
            doc.head.append(copy)
          })
      )
    )
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
    await tick()
    const main = doc.querySelector('main')
    check(main, 'shipped renderer did not mount')
    const text = () => main.innerText
    const cards = () => [...main.querySelectorAll('article')]
    const rates = () => cards().map((card) => card.querySelector('.win').textContent.trim())
    const compactHeight = () => Math.ceil(main.getBoundingClientRect().height)
    const sourceRow = (card, source) => card.querySelector('dl > [data-source="' + source + '"]')
    const sourceText = (i, source) =>
      sourceRow(cards()[i], source).querySelector('dd').innerText.replace(/\s+/g, '')
    const button = (caption) =>
      [...main.querySelectorAll('button')].find((b) => b.textContent.trim() === caption)
    const assertSourceLayout = (card) => {
      const lines = [...card.querySelectorAll('dl > div')]
      check(lines.length === 3, 'each candidate should have exactly three source rows')
      const names = lines.map((row) => row.querySelector('dt')?.innerText.replace(/\s/g, ''))
      check(names.join('|') === 'AramHex|OP.GG|腾讯101', 'source names/order ' + names.join('|'))
      const boxes = lines.map((line) => line.getBoundingClientRect())
      check(
        boxes[0].bottom <= boxes[1].top + 1 && boxes[1].bottom <= boxes[2].top + 1,
        'sources share the same line'
      )
      for (const line of lines) {
        const value = line.querySelector('dd')
        const sourceText = doc.createRange()
        sourceText.selectNodeContents(line.querySelector('dt'))
        check(
          sourceText.getBoundingClientRect().right + 1 <= value.getBoundingClientRect().left,
          'source label overlaps its metric: ' + line.innerText
        )
        check(value.innerText.length > 0, 'blank source value')
        check(
          line.scrollWidth <= line.clientWidth + 1 && value.scrollWidth <= value.clientWidth + 1,
          'source metrics overflow the card (' +
            value.scrollWidth +
            '/' +
            value.clientWidth +
            'px): ' +
            line.innerText
        )
      }
    }
    const assertCompact = (count) => {
      check(
        main.classList.contains('compact') && !main.querySelector('nav'),
        'locked view must be compact'
      )
      check(cards().length === count, 'expected ' + count + ' cards')
      cards().forEach(assertSourceLayout)
      check(
        rates().every((rate, i) => rate === (samples[i].winRate * 100).toFixed(2) + '%'),
        'rate values differ from the packaged snapshot'
      )
      check(
        cards().every((card, i) => card.querySelector('strong').textContent === samples[i].name),
        'card order changed'
      )
      check(compactHeight() <= win.innerHeight, 'compact card statistics are clipped')
      check(
        doc.documentElement.scrollWidth <= win.innerWidth,
        'compact content overflows horizontally'
      )
      check(6 + compactHeight() < 720 * 0.35, 'compact view crosses the card title area')
    }
    if (captureCount) {
      const candidates = samples.slice(0, captureCount)
      const [first, second] = [...candidates].sort((a, b) => b.winRate - a.winRate)
      const best =
        candidates.every((row) => row.ranked) && first.winRate > second.winRate ? first.id : null
      frame.style.width = captureCount === 3 ? '734px' : '979px'
      update({ slots: ids.slice(0, captureCount), best, shortcutKeys: preview.shortcutKeys })
      await tick()
      assertCompact(captureCount)
      keepForScreenshot = true
      return { x: 0, y: 0, width: win.innerWidth, height: compactHeight(), scale: 1 }
    }
    assertCompact(3)
    check(
      text().includes(keys.hide) && text().includes(keys.edit),
      'configured shortcuts missing from locked header'
    )
    const threeCardHeight = compactHeight()
    frame.style.width = '979px'
    update({ slots: ids })
    await tick()
    assertCompact(4)
    const fourCardHeight = compactHeight()

    // Only this regression scenario injects source metrics. Captures above use the
    // actual snapshot/ratings returned by the packaged bridge.
    const columns = [
      { opggTier: 0, grade: 'C', pickRate: 0.0069, opggPerformance: 79.36, opggPopular: 0 },
      { opggTier: 3, grade: null, pickRate: 0, opggPerformance: null, opggPopular: 0.2 },
      {
        opggTier: null,
        grade: 'A+',
        pickRate: null,
        winRate: 0,
        wins: 0,
        games: 1,
        lowSample: true
      },
      {
        opggTier: null,
        grade: null,
        pickRate: null,
        winRate: null,
        wins: null,
        games: null,
        lowSample: false
      }
    ]
    update({
      view: { ...preview.view, rows: samples.map((row, i) => ({ ...row, ...columns[i] })) }
    })
    await tick()
    const expectMetric = (card, source, ...parts) => {
      const value = sourceText(card, source)
      check(
        parts.every((part) => value.includes(part)),
        source + ' row ' + card + ' expected ' + parts.join(', ') + ', got ' + value
      )
    }
    expectMetric(0, 'opgg', '强度S', '表现分79.36', '热度0')
    expectMetric(0, 'tencent', '0.69%', 'C级')
    expectMetric(1, 'opgg', '强度C', '表现分暂无', '热度0.2')
    expectMetric(1, 'tencent', '0.00%', '评级暂无')
    expectMetric(2, 'aramhex', '0.00%', '低样本')
    expectMetric(2, 'opgg', '暂无')
    expectMetric(2, 'tencent', '暂无', 'A+级')
    for (const source of ['aramhex', 'opgg', 'tencent']) expectMetric(3, source, '暂无')
    check(
      !sourceText(0, 'aramhex').includes('低样本') && !text().includes('人次'),
      'normal compact cards should only show a low-sample warning'
    )
    frame.style.width = '680px'
    await tick()
    cards().forEach(assertSourceLayout)
    const measuredView = live.view
    update({
      historical: true,
      patch: null,
      view: {
        ...measuredView,
        applicable: false,
        rows: measuredView.rows.map((row) => ({
          ...row,
          winRate: 1,
          lowSample: true,
          pickRate: 1,
          grade: null
        }))
      }
    })
    await tick()
    cards().forEach(assertSourceLayout)
    update({ historical: false, patch: preview.view.patch, view: measuredView })
    frame.style.width = '979px'

    update({ locked: false })
    await tick()
    button('设置').click()
    await tick()
    button('统计来源').click()
    await tick()
    const detailText = cards()[0].innerText
    check(
      detailText.includes(samples[0].games.toLocaleString('zh-CN')) &&
        detailText.includes(samples[0].wins.toLocaleString('zh-CN')),
      'sample and wins missing from details'
    )
    check(
      /表现分\s*[·：:]?\s*79\.36/.test(detailText) && /热度\s*[·：:]?\s*0(?:\s|$)/.test(detailText),
      'OP.GG detail values must retain their original scale, including zero: ' + detailText
    )

    update({ locked: true, slots: ids.slice(0, 3), best: ids[0], view: preview.view })
    await tick()
    check(
      cards()[0].querySelector('.card-title small')?.textContent.trim() === '本屏胜率最高' &&
        cards().filter((card) => card.classList.contains('best')).length === 1,
      'winner badge should identify win rate as its source'
    )

    update({ locked: false, best: null, slots: ids, patch: null, view: hiddenView })
    await tick()
    check(
      text().includes('游戏版本待确认') && rates().every((rate) => rate === '暂无'),
      'unknown patch must explain missing rates'
    )
    check(button('查看历史胜率'), 'missing historical-rate control')
    button('查看历史胜率').click()
    await tick()
    check(
      actions.includes('history') &&
        text().includes('历史持有胜率') &&
        text().includes(preview.view.patch),
      'historical rates missing their patch or label'
    )
    check(
      rates().every((rate, i) => rate === (samples[i].winRate * 100).toFixed(2) + '%'),
      'historical rates differ from the snapshot'
    )
    check(!main.querySelector('article.best'), 'historical rates advertised as a current best pick')
    button('英雄榜').click()
    await tick()
    check(!!main.querySelector('tbody tr'), 'expanded ranking list missing')
    const footer = main.querySelector('footer')
    footer.scrollIntoView({ block: 'end' })
    check(
      footer.getBoundingClientRect().bottom <= win.innerHeight + 1,
      'expanded footer is unreachable at the capped native height'
    )
    update({
      hero: 0,
      locked: true,
      historical: false,
      slots: [ids[0], null, ids[2]],
      view: { ...hiddenView, rows: [] }
    })
    await tick()
    check(
      !main.querySelector('table') && main.classList.contains('compact'),
      'locking did not collapse the expanded list'
    )
    check(
      text().includes('等待识别英雄') && rates().every((rate) => rate === '暂无'),
      'missing champion should explain the unavailable rates'
    )
    check(
      cards()[1].querySelector('strong').textContent === '未识别',
      'unrecognized slot moved or disappeared'
    )
    return {
      threeCardHeight,
      fourCardHeight,
      sourceRows: true,
      independentMissingValues: true,
      sourceDetails: true,
      snapshot: preview.view.patch,
      unknownPatch: true,
      historicalRates: true,
      missingChampion: true,
      expandedScroll: true
    }
  } finally {
    if (!keepForScreenshot) frame.remove()
  }
}

export async function replayOverlay(evaluate, overlay, outputDir) {
  const run = (count) => evaluate(overlay, '(' + renderScenarios.toString() + ')(' + count + ')')
  const result = await run(0)
  if (outputDir) {
    // Give the real reference providers one refresh cycle for the example screenshots.
    // The replay still captures the visible missing fields when a provider is offline.
    const deadline = Date.now() + 12_000
    while (Date.now() < deadline) {
      const ready = await evaluate(
        overlay,
        'window.hexOverlay.read().then(s => s.view.rows.some(r => r.opggTier != null && r.pickRate != null))'
      )
      if (ready) break
      await wait(400)
    }
    await mkdir(outputDir, { recursive: true })
    await overlay('Emulation.setDeviceMetricsOverride', {
      width: 1000,
      height: 550,
      deviceScaleFactor: 1,
      mobile: false
    })
    try {
      for (const count of [3, 4]) {
        const clip = await run(count)
        const screenshot = await overlay('Page.captureScreenshot', { format: 'png', clip })
        await writeFile(
          join(outputDir, 'hex-overlay-' + count + '-cards.png'),
          Buffer.from(screenshot.data, 'base64')
        )
        await evaluate(overlay, "document.getElementById('hex-cards-replay').remove()")
      }
    } finally {
      await overlay('Emulation.clearDeviceMetricsOverride')
    }
  }
  return result
}
