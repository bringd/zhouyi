// 视觉基线与横向溢出取证：用本机 Chrome + CDP 抓「当前线上」每个路由的整页截图。
// 用途：改造前后对比、发布回退时确认「退回后长得和以前一样」。
// 纯取证脚本，不写业务数据、不发业务请求（除了 GET 页面本身）。
//
//   node scripts/baseline-shots.mjs                        # 默认抓线上 + 11 条路由 + 2 个视口
//   node scripts/baseline-shots.mjs --base http://localhost:5173 --out docs/mockups/xxx
//   node scripts/baseline-shots.mjs --only /,/codex         # 只抓指定路由
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 19341

const argv = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const base = arg('base', 'https://orix-studio.pages.dev').replace(/\/$/, '')
const outDir = path.resolve(arg('out', 'docs/mockups/2026-12-01-baseline'))
const only = arg('only', '') ? arg('only').split(',').map((s) => s.trim()) : null

const SEED_RECORD_ID = '11111111-1111-4111-8111-111111111111'
const SEED_RECORD = {
  id: SEED_RECORD_ID,
  type: 'three-number',
  createdAt: 1763635200000,
  question: '这段时间该不该换一份工作？',
  numbers: [365, 248, 635],
  region: 'Asia/Shanghai',
  timezone: 'Asia/Shanghai',
  mainHexagramId: 46,
  movingLine: 5,
  changedHexagramId: 48,
  aiInterpretation: [
    '## 卦象概要',
    '地中生木，升。柔顺而顺势，积小成高。',
    '## 当前状态',
    '你正处在一个缓慢上升的位置，力量还不够，但方向没有错。',
    '## 变化原因',
    '六五居尊而守中，动而应二，转机来自一次主动的靠近。',
    '## 后续趋势',
    '守正则吉，急躁则滞。三个月内会有一次明确的机会窗口。',
    '## 行动建议',
    '先把一件事做深，再谈换不换；用一次对话试探而非一次跳槽决断。',
    '## 风险提醒',
    '升而不已必困。别把上升当常态，给自己留退路。',
  ].join('\n\n'),
  version: 1,
}

const ROUTES = [
  { name: 'home', path: '/' },
  { name: 'codex', path: '/codex' },
  { name: 'hexagram-detail', path: '/hexagram/46' },
  { name: 'divination', path: '/divination' },
  { name: 'result', path: `/result/${SEED_RECORD_ID}` },
  { name: 'records', path: '/records' },
  { name: 'settings', path: '/settings' },
  { name: 'feed', path: '/feed' },
  { name: 'yao-design-compare', path: '/yao-design-compare' },
  { name: 'design-preview', path: '/design-preview' },
  { name: 'not-found', path: '/this-route-does-not-exist' },
].filter((r) => !only || only.includes(r.path) || only.includes(r.name))

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, mobile: false, scale: 1 },
  { name: 'mobile', width: 390, height: 844, mobile: true, scale: 1 },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(outDir, '.chrome-profile')}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

let ws
try {
  let tabs = null
  for (let i = 0; i < 80; i++) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      if (tabs.some((t) => t.type === 'page')) break
    } catch {}
    await sleep(200)
  }
  if (!tabs) throw new Error('Chrome CDP 未就绪')
  const tab = tabs.find((t) => t.type === 'page')
  ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })

  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, { resolve, reject })
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    return r.result?.value
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await mkdir(outDir, { recursive: true })

  // 预热：先打开源站，播种 localStorage（记录页/结果页依赖它）
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `${base}/` })
  await sleep(1200)
  await evaluate(`localStorage.setItem('zhouyi:records', ${JSON.stringify(JSON.stringify([SEED_RECORD]))}); true`)

  const report = []
  for (const vp of VIEWPORTS) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: vp.scale,
      mobile: vp.mobile,
    })
    for (const route of ROUTES) {
      const url = `${base}${route.path}`
      const t0 = Date.now()
      await send('Page.navigate', { url })
      // 等 load + 字体 + 一拍渲染
      for (let i = 0; i < 40; i++) {
        const ready = await evaluate('document.readyState === "complete"')
        if (ready) break
        await sleep(100)
      }
      await evaluate('document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true')
      // 等 React 真正挂载出内容（懒加载 chunk 首次可能慢），最多 10s
      for (let i = 0; i < 100; i++) {
        const n = await evaluate('(() => { const m = document.querySelector("main"); return m ? m.textContent.trim().length : -1 })()')
        if (n > 0) break
        await sleep(100)
      }
      await sleep(350)

      const meta = await evaluate(`(() => {
        const de = document.documentElement
        const main = document.querySelector('main')
        const overflow = de.scrollWidth - window.innerWidth
        const offenders = []
        if (overflow > 1) {
          for (const el of document.querySelectorAll('*')) {
            const r = el.getBoundingClientRect()
            if (r.right > window.innerWidth + 1 && r.width > 0) {
              offenders.push((el.tagName.toLowerCase()) + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' right=' + Math.round(r.right))
              if (offenders.length >= 5) break
            }
          }
        }
        return {
          title: document.title,
          scrollWidth: de.scrollWidth,
          innerWidth: window.innerWidth,
          docHeight: de.scrollHeight,
          hasMain: !!main,
          mainTextLen: main ? main.textContent.trim().length : 0,
          overflow,
          offenders,
          appearance: de.dataset.appearance || null,
        }
      })()`)

      const layout = await send('Page.getLayoutMetrics')
      const fullHeight = Math.min(Math.ceil(layout.cssContentSize.height), 6000)
      const shot = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: vp.width, height: fullHeight, scale: 1 },
      })
      const file = `${vp.name}-${route.name}.png`
      await writeFile(path.join(outDir, file), Buffer.from(shot.data, 'base64'))

      report.push({
        viewport: vp.name,
        route: route.name,
        path: route.path,
        url,
        file,
        shotHeight: fullHeight,
        loadMs: Date.now() - t0,
        ...meta,
      })
      process.stdout.write(
        `${vp.name.padEnd(7)} ${route.name.padEnd(18)} main=${String(meta.mainTextLen).padStart(5)} overflow=${meta.overflow}` +
          (meta.overflow > 1 ? `  ⚠ ${meta.offenders.join(' | ')}` : '') +
          '\n',
      )
    }
  }

  const manifest = {
    capturedAt: new Date().toISOString(),
    base,
    viewports: VIEWPORTS.map((v) => `${v.name} ${v.width}x${v.height}`),
    routes: ROUTES.map((r) => r.path),
    seedRecordId: SEED_RECORD_ID,
    note: '仅在浏览器内播种一条本地记录以渲染结果页；未调用任何写接口。',
    screens: report,
    problems: report.filter((r) => r.overflow > 1 || !r.hasMain || r.mainTextLen === 0),
  }
  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log(`\n${report.length} 张截图 → ${outDir}`)
  console.log(`异常项：${manifest.problems.length}`)
  for (const p of manifest.problems) {
    console.log(`  ⚠ ${p.viewport} ${p.path} overflow=${p.overflow} main=${p.mainTextLen} offenders=${p.offenders.join(',')}`)
  }
  await send('Browser.close').catch(() => {})
} finally {
  ws?.close()
  chrome.kill()
}
