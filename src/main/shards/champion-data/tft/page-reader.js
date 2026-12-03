// Runs in a sandboxed, isolated Chromium world on a fixed first-party page.
;(() => {
  if (location.hostname === 'www.metatft.com') {
    const text = document.body?.innerText ?? ''
    if (!/Set\s*19\b/i.test(text)) return null
    const result = text.match(
      /We recommend\s+([^.!?]{3,220}?)\s+as the best build for\s+([^.!?\n]{1,50}?)\s+in TFT/i
    )
    if (!result) return null
    const items = result[1]
      .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
      .map((s) => s.trim())
      .filter(Boolean)
    return { name: result[2].trim(), items }
  }

  const title = document.querySelector('h1')?.textContent || ''
  const patch = title.match(/(19\.\d+[a-z]?)/i)?.[1]
  if (!patch || !/第\s*19\s*赛季/.test(title)) return null
  const comps = []
  const names = new Set([
    '史密奇',
    '娑娜',
    '洛',
    '纳什男爵',
    '努努和威朗普',
    '厄斐琉斯',
    '厄运小姐',
    '塔莉垭',
    '奈德丽',
    '崔斯特',
    '弗拉基米尔',
    '提莫',
    '李青',
    '格温',
    '泽丽',
    '派克',
    '芮尔',
    '莫德凯撒',
    '蒙多医生',
    '蔚',
    '迦娜',
    '阿卡丽',
    '亚索',
    '凯尔',
    '孙悟空',
    '希瓦娜',
    '悠米',
    '扎克',
    '拉露恩',
    '格雷福斯',
    '梅尔',
    '永恩',
    '洛克',
    '烬',
    '盖伦',
    '约里克',
    '蕾欧娜',
    '薇恩',
    '金克丝',
    '锤石',
    '阿利斯塔',
    '阿狸',
    '阿萝拉',
    '霞',
    '伊芙琳',
    '佛耶戈',
    '加里奥',
    '卡莎',
    '奎桑提',
    '巴德',
    '布隆',
    '德莱文',
    '提伯斯',
    '斯维因',
    '玛尔扎哈',
    '纳尔',
    '奥拉夫',
    '辛德拉',
    '雷克顿',
    '俄洛伊',
    '佐伊',
    '塔里克',
    '阿木木',
    '艾克',
    '拉克丝',
    '妮蔻',
    '贝蕾亚',
    '卡蜜尔',
    '凯隐',
    '吉格斯',
    '可酷伯',
    '萨勒芬妮',
    '璐璐',
    '崔丝塔娜',
    '内瑟斯',
    '卢锡安',
    '贾克斯',
    '卡特琳娜',
    '卡尔萨斯',
    '安妮',
    '伊莉丝'
  ])
  for (const heading of document.querySelectorAll('h2')) {
    const name = heading.textContent.trim()
    if (!name || name.length > 120) continue
    let card = heading
    while (card && !card.innerText.includes('前四率')) card = card.parentElement
    if (!card || card.querySelectorAll('h2').length > 1) continue
    const href = (
      heading.closest('a') ||
      heading.querySelector('a') ||
      card.querySelector('a[href*="deckId="]')
    )?.href
    if (!href) continue
    const lines = card.innerText
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const stats = lines.join(' ')
    const number = (label) => {
      const m = stats.match(new RegExp(label + '\\s*([\\d.]+)'))
      return m ? Number(m[1]) : null
    }
    const unitNames = [
      ...lines,
      ...Array.from(card.querySelectorAll('img[alt]'), (im) => im.alt.trim())
    ]
    const units = [...new Set(unitNames.filter((value) => names.has(value)))]
    const plan = lines.find((s) => /追三星|快速升级|慢升|慢搜|刷新|连胜/.test(s)) || ''
    const avg = number('平均名次'),
      win = number('胜率'),
      top4 = number('前四率')
    if (!units.length || avg === null || win === null || top4 === null) continue
    if (!comps.some((c) => c.name === name)) {
      comps.push({ name, units, avg, win, top4, pick: number('挑选率'), plan, url: href })
    }
  }
  return comps.length ? { patch, comps } : null
})()
