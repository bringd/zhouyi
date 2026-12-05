/* 首屏截图：只拍视口内（不整页），用来在对话里看细节
   node shots-fold.mjs  →  shots/fold-*.png + fold-desktop.png + fold-mobile.png */
import { spawn } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const shots = path.join(dir, 'shots')
await mkdir(shots, { recursive: true })

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 19361
const url = `file:///${dir.replaceAll('\\', '/')}/index.html?capture=1`

const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${path.join(dir, '.chrome-profile-fold')}`,
  'about:blank',
], { stdio: 'ignore' })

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
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (!m.id) return
    const p = pending.get(m.id)
    pending.delete(m.id)
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, { resolve, reject })
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const evaluate = async (expr) =>
    (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value

  await send('Page.enable')

  const views = [
    { name: 'desktop', width: 1440, height: 900, scale: 1 },
    { name: 'mobile', width: 390, height: 844, scale: 2 },
  ]
  const skins = ['qinglan', 'zhusha', 'yehang']
  const pages = ['home', 'cast', 'result']

  for (const v of views) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: v.width, height: v.height, deviceScaleFactor: v.scale, mobile: v.name === 'mobile',
    })
    await send('Page.navigate', { url })
    await new Promise((r) => setTimeout(r, 420))
    await evaluate('document.fonts.ready.then(() => true)')

    for (const skin of skins) {
      await evaluate(`document.querySelector('.skins__btn[data-skin="${skin}"]').click(); true`)
      for (const page of pages) {
        await evaluate(`document.querySelector('[data-page-tab="${page}"]').click(); scrollTo(0, 0); true`)
        await new Promise((r) => setTimeout(r, 260))
        const img = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
        await writeFile(path.join(shots, `fold-${v.name}-${skin}-${page}.png`), Buffer.from(img.data, 'base64'))
      }
    }
  }

  /* ---- 拼对照图 ---- */
  const sheet = async (view, cols, outName) => {
    const html = `<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;padding:28px;background:#fbfaf5;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;color:#2b2b2b}
      h1{margin:0 0 4px;font-size:22px;letter-spacing:.04em;font-weight:600}
      p{margin:0 0 22px;font-size:12px;color:#7a7a72;letter-spacing:.06em}
      .grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:16px}
      .hd{grid-column:1/-1;margin:14px 0 0;font-size:12px;letter-spacing:.22em;color:#8a8478;border-top:1px solid #e6e2d5;padding-top:12px}
      .hd:first-of-type{border-top:0;padding-top:0;margin-top:0}
      figure{margin:0}img{width:100%;display:block;border:1px solid #ddd9cc;border-radius:4px}
      figcaption{margin-top:6px;font-size:11px;color:#6c6c64;letter-spacing:.08em;display:flex;justify-content:space-between}
      figcaption b{color:#2b2b2b;font-weight:600}
    </style><h1>山海长卷 · 首屏对照</h1><p>视口内截图（不整页），便于看清层次与字号</p><div class="grid">${
      pages.map((page) => {
        const label = { home: '首页 HOME', cast: '起卦 CAST', result: '结果 RESULT' }[page]
        return `<p class="hd">${label}</p>` + skins.map((skin) => {
          const nm = { qinglan: '青岚书院', zhusha: '朱砂册页', yehang: '夜航星图' }[skin]
          return `<figure><img src="shots/fold-${view}-${skin}-${page}.png" alt="${nm} ${label}"><figcaption><b>${nm}</b><span>${page}</span></figcaption></figure>`
        }).join('')
      }).join('')
    }</div>`
    const tmp = path.join(dir, `.sheet-${view}.html`)
    await writeFile(tmp, html)
    await send('Emulation.setDeviceMetricsOverride', { width: view === 'desktop' ? 1560 : 1240, height: 1000, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: `file:///${tmp.replaceAll('\\', '/')}` })
    await new Promise((r) => setTimeout(r, 500))
    await evaluate(`Promise.all([...document.images].map((i) => i.decode().catch(() => null)))`)
    await new Promise((r) => setTimeout(r, 300))
    const height = await evaluate('document.documentElement.scrollHeight')
    const width = await evaluate('innerWidth')
    const img = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })
    await writeFile(path.join(dir, outName), Buffer.from(img.data, 'base64'))
    console.log(outName, width, 'x', height)
  }

  await sheet('desktop', 3, 'fold-desktop.png')
  await sheet('mobile', 3, 'fold-mobile.png')

  await send('Browser.close').catch(() => {})
} finally {
  ws?.close()
  chrome.kill()
}
