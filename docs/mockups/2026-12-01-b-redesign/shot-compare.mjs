import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 19358
const chrome = spawn(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(dir, '.chrome-profile-compare')}`, 'about:blank'], { stdio: 'ignore' })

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
  await send('Emulation.setDeviceMetricsOverride', { width: 1520, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `file:///${dir.replaceAll('\\', '/')}/compare.html` })
  await new Promise((r) => setTimeout(r, 800))
  await evaluate(`Promise.all([...document.images].map((img) => img.decode().catch(() => null)))`)
  await new Promise((r) => setTimeout(r, 300))
  const height = await evaluate('document.documentElement.scrollHeight')
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1520, height, scale: 1 } })
  await writeFile(path.join(dir, 'compare-skins.png'), Buffer.from(shot.data, 'base64'))
  console.log('compare-skins.png', 1520, 'x', height)
  await send('Browser.close').catch(() => {})
} finally { ws?.close(); chrome.kill() }
