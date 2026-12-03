import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import { verifyChampionSelect } from './hex-champion-select-smoke.mjs'
import { replayOverlay } from './hex-ui-replay.mjs'
import { verifyTftActivity } from './tft-activity-smoke.mjs'

const exe = process.argv[2]
if (!exe) throw new Error('Pass the packaged HaiDou.exe path')
const temp = await mkdtemp(join(tmpdir(), 'haidou-smoke-'))
const portProbe = createServer()
await new Promise((ok) => portProbe.listen(0, '127.0.0.1', ok))
const port = portProbe.address().port
await new Promise((ok) => portProbe.close(ok))
const child = spawn(
  resolve(exe),
  [
    '--hex-smoke-offline',
    '--remote-debugging-port=' + port,
    '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + temp
  ],
  { windowsHide: true, stdio: 'ignore' }
)
let sequence = 0
const connections = []
async function page(fragment) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error('Packaged app exited: ' + child.exitCode)
    const pages = await fetch('http://127.0.0.1:' + port + '/json/list')
      .then((r) => r.json())
      .catch(() => [])
    const target = pages.find((t) => t.type === 'page' && t.url.includes(fragment))
    if (target) {
      const socket = new WebSocket(target.webSocketDebuggerUrl)
      await new Promise((ok, fail) => {
        socket.onopen = ok
        socket.onerror = fail
      })
      connections.push(socket)
      return async (method, params) =>
        new Promise((ok, fail) => {
          const id = ++sequence
          const timeout = setTimeout(() => {
            socket.removeEventListener('message', fn)
            fail(Error(method + ' timed out'))
          }, 10000)
          const fn = ({ data }) => {
            const message = JSON.parse(data)
            if (message.id !== id) return
            socket.removeEventListener('message', fn)
            clearTimeout(timeout)
            message.error ? fail(Error(message.error.message)) : ok(message.result)
          }
          socket.addEventListener('message', fn)
          socket.send(JSON.stringify({ id, method, params }))
        })
    }
    await wait(350)
  }
  throw new Error('Missing window: ' + fragment + '; test profile ' + temp)
}
async function evaluate(session, expression) {
  const data = await session('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  })
  if (data.exceptionDetails)
    throw Error(data.exceptionDetails.exception?.description || data.exceptionDetails.text)
  return data.result.value
}
async function until(fn) {
  for (let i = 0; i < 80; i++) {
    const value = await fn()
    if (value) return value
    await wait(200)
  }
  throw Error('Timed out waiting for a UI condition')
}
try {
  const main = await page('main-window.html')
  await until(() =>
    evaluate(
      main,
      "Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('海斗浮窗'))"
    )
  )
  const outputDir =
    process.argv[3] && !process.argv[3].startsWith('--') ? resolve(process.argv[3]) : undefined
  const tftOnly = process.argv.includes('--tft-only')
  const selection = await (tftOnly ? verifyTftActivity : verifyChampionSelect)({
    main,
    page,
    evaluate,
    until,
    exe,
    profileDir: temp,
    outputDir
  })
  if (tftOnly) {
    console.log(JSON.stringify({ tft: selection }))
  } else if (process.argv.includes('--selection-only')) {
    console.log(JSON.stringify({ championSelect: selection }))
  } else {
    await evaluate(
      main,
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('海斗浮窗')).click()"
    )
    const overlay = await page('hex-overlay.html')
    await until(() =>
      evaluate(
        overlay,
        "document.querySelectorAll('article').length===3 && !!document.querySelector('.scroll tbody tr')"
      )
    )
    const pick = async (index, id) =>
      evaluate(
        overlay,
        "(()=>{const input=document.querySelectorAll('article input')[" +
          index +
          ']; input.value=' +
          JSON.stringify(String(id)) +
          ";input.dispatchEvent(new Event('change',{bubbles:true}));})()"
      )
    await pick(0, 1349)
    await until(() =>
      evaluate(
        overlay,
        "document.querySelector('article').innerText.includes('50.71%') || (document.querySelector('article strong').textContent==='终极唤醒' && !document.querySelector('article .win').innerText.includes('暂无'))"
      )
    )
    await pick(2, 3078)
    await until(() =>
      evaluate(
        overlay,
        "document.querySelectorAll('article strong')[2].textContent.includes('鼓声')"
      )
    )
    const data = await evaluate(
      overlay,
      "({names:[...document.querySelectorAll('article strong')].map(e=>e.innerText),missing:document.querySelectorAll('article')[1].innerText,best:document.querySelectorAll('article.best').length, rows:document.querySelectorAll('tbody tr').length,first:document.querySelector('article').innerText})"
    )
    assert.equal(data.names[1], '未识别')
    assert.match(data.missing, /暂无/)
    assert.equal(data.best, 0)
    assert.ok(data.rows > 20)
    const inGameReplay = await replayOverlay(evaluate, overlay, outputDir)
    await evaluate(
      overlay,
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('快捷键设置')).click()"
    )
    await until(() =>
      evaluate(overlay, "!!document.querySelector('select[aria-label=显隐快捷键]')")
    )
    const shortcuts = await evaluate(
      overlay,
      "({hide:document.querySelector('select[aria-label=显隐快捷键]').value,edit:document.querySelector('select[aria-label=交互快捷键]').value,notice:document.querySelector('.notice')?.innerText})"
    )
    assert.equal(shortcuts.hide, 'Ctrl+Shift+F9')
    assert.equal(shortcuts.edit, 'Ctrl+Shift+F10')
    assert.match(shortcuts.notice, /未注册|无法向系统注册|占用|不可用/)
    await evaluate(
      overlay,
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('个卡位')).click()"
    )
    await until(() => evaluate(overlay, "document.querySelectorAll('article').length===4"))
    assert.deepEqual(
      (
        await evaluate(
          overlay,
          "[...document.querySelectorAll('article strong')].map(e=>e.innerText)"
        )
      ).slice(0, 3),
      data.names
    )
    if (process.argv[3]) {
      const dir = resolve(process.argv[3])
      await mkdir(dir, { recursive: true })
      const shot = await overlay('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(dir, 'hex-overlay-smoke.png'), Buffer.from(shot.data, 'base64'))
    }
    await evaluate(
      overlay,
      "Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='穿透').click()"
    )
    await until(() => evaluate(overlay, 'window.hexOverlay.read().then(s=>s.locked)'))
    const reopen = () =>
      evaluate(
        main,
        "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('海斗浮窗')).click()"
      )
    await reopen()
    await until(() => evaluate(overlay, 'window.hexOverlay.read().then(s=>!s.locked)'))
    await evaluate(
      overlay,
      "Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='隐藏').click()"
    )
    await until(() => evaluate(overlay, "document.visibilityState==='hidden'"))
    await reopen()
    await until(() => evaluate(overlay, "document.visibilityState==='visible'"))
    console.log(
      JSON.stringify({
        mainEntry: 'OK',
        championSelect: selection,
        offlineData: 'OK',
        manualSlotEdit: 'OK',
        missingSlot: 'OK',
        fourSlots: 'OK',
        shortcutSettingsAndRecovery: 'OK',
        inGameReplay,
        ...data
      })
    )
  }
} finally {
  for (const conn of connections) conn.close()
  child.kill()
}
