import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 19351
const chrome = spawn(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(dir, '.chrome-profile-dbg')}`, 'about:blank'], { stdio: 'ignore' })

const targets = [
  { name: 'hero', selector: '.hero', width: 1440, height: 900, skin: 'qinglan' },
  { name: 'hero-zhusha', selector: '.hero', width: 1440, height: 900, skin: 'zhusha' },
  { name: 'hero-yehang', selector: '.hero', width: 1440, height: 900, skin: 'yehang' },
  { name: 'daily', selector: '.daily', width: 1440, height: 900, skin: 'qinglan' },
  { name: 'cast', selector: '.page-body--cast', width: 1440, height: 900, skin: 'qinglan', page: 'cast' },
  { name: 'result', selector: '.page-body--result', width: 1440, height: 900, skin: 'qinglan', page: 'result' },
]

let ws
try {
  let tabs
  for (let i = 0; i < 80; i += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      if (tabs.some((t) => t.type === 'page')) break
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  const tab = tabs.find((t) => t.type === 'page')
  ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) } }
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })) })
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value
  await send('Page.enable')

  for (const t of targets) {
    await send('Emulation.setDeviceMetricsOverride', { width: t.width, height: t.height, deviceScaleFactor: 2, mobile: false })
    await send('Page.navigate', { url: `file:///${dir.replaceAll('\\', '/')}/index.html?capture=1` })
    await new Promise((r) => setTimeout(r, 400))
    await evaluate(`document.querySelector('.skins__btn[data-skin="${t.skin}"]').click(); ${t.page ? `document.querySelector('[data-page-tab="${t.page}"]').click();` : ''} true`)
    await new Promise((r) => setTimeout(r, 400))
    const box = await evaluate(`(() => { const el = document.querySelector('${t.selector}'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x), y: r.y + scrollY, width: Math.min(r.width, innerWidth), height: Math.min(r.height, 4000) } })()`)
    if (!box) { console.log('missing', t.name); continue }
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...box, scale: 1 } })
    await writeFile(path.join(dir, 'shots', `zoom-${t.name}.png`), Buffer.from(shot.data, 'base64'))
    console.log(t.name, JSON.stringify(box))
  }
  await send('Browser.close').catch(() => {})
} finally { ws?.close(); chrome.kill() }

