// 视觉基线与横向溢出取证：用本机 Chrome + CDP 抓「当前线上」每个路由的整页截图。
// 用途：改造前后对比、发布回退时确认「退回后长得和以前一样」。
// 纯取证脚本，不写业务数据、不发业务请求（除了 GET 页面本身）。
//
//   node scripts/baseline-shots.mjs                        # 默认抓线上 + 11 条路由 + 4 个视口
//   node scripts/baseline-shots.mjs --base http://localhost:5173 --out docs/mockups/xxx
//   node scripts/baseline-shots.mjs --only /,/codex         # 只抓指定路由
//   node scripts/baseline-shots.mjs --viewports mobile-375,tablet-768   # 只抓指定视口
//   node scripts/baseline-shots.mjs --no-freeze             # 保留动画（hash 会不稳定）
//   node scripts/baseline-shots.mjs --no-seed               # 不固定 Math.random（hash 会不稳定）
//   node scripts/baseline-shots.mjs --compare a/manifest.json b/manifest.json   # 两次连跑 hash 对账
//
// 截图前默认做两件事：把动画/过渡压成 0 秒（落在终态）、给 Math.random 换固定种子，
// 这样两次连跑的 sha256 才能一致；manifest.json 记录 Chrome 版本、视口与每张截图的 sha256，
// 供「两次连跑 hash 全一致」验收。
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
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
const onlyViewports = arg('viewports', '')
  ? arg('viewports').split(',').map((s) => s.trim())
  : null
const freezeAnimations = !argv.includes('--no-freeze')
const seedRandom = !argv.includes('--no-seed')

// 两次连跑对账：先比 sha256；hash 不同再逐像素比一次，把「肉眼看不出的渲染噪声」
// （maxDelta ≤ --tolerance-max-delta 且超阈值像素占比 ≤ --tolerance-ratio）单独归类。
if (argv.includes('--compare')) {
  const i = argv.indexOf('--compare')
  const [aPath, bPath] = [argv[i + 1], argv[i + 2]]
  if (!aPath || !bPath) {
    console.error('用法：--compare <manifestA.json> <manifestB.json> [--tolerance-max-delta 4] [--tolerance-ratio 0.001]')
    process.exit(2)
  }
  const tolDelta = Number(arg('tolerance-max-delta', '4'))
  const tolRatio = Number(arg('tolerance-ratio', '0.001'))
  const load = async (p) => JSON.parse(await readFile(path.resolve(p), 'utf8'))
  const [a, b] = [await load(aPath), await load(bPath)]
  const dirOf = (p) => path.dirname(path.resolve(p))
  const key = (s) => `${s.viewport}|${s.route}`
  const mapOf = (m) => new Map(m.screens.map((s) => [key(s), s]))
  const [ma, mb] = [mapOf(a), mapOf(b)]

  const decodePng = (buf) => {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG')
    let off = 8
    let width = 0
    let height = 0
    let bitDepth = 0
    let colorType = 0
    let interlace = 0
    const idat = []
    while (off < buf.length) {
      const len = buf.readUInt32BE(off)
      const type = buf.toString('latin1', off + 4, off + 8)
      const data = buf.subarray(off + 8, off + 8 + len)
      if (type === 'IHDR') {
        width = data.readUInt32BE(0)
        height = data.readUInt32BE(4)
        bitDepth = data[8]
        colorType = data[9]
        interlace = data[12]
      } else if (type === 'IDAT') idat.push(data)
      else if (type === 'IEND') break
      off += 12 + len
    }
    if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
      throw new Error(`不支持的 PNG（depth=${bitDepth} color=${colorType} interlace=${interlace}）`)
    }
    const channels = colorType === 6 ? 4 : 3
    const raw = inflateSync(Buffer.concat(idat))
    const stride = width * channels
    const out = Buffer.alloc(height * stride)
    let prev = Buffer.alloc(stride)
    for (let y = 0; y < height; y++) {
      const base = y * (stride + 1)
      const filter = raw[base]
      const line = raw.subarray(base + 1, base + 1 + stride)
      const cur = out.subarray(y * stride, (y + 1) * stride)
      for (let x = 0; x < stride; x++) {
        const left = x >= channels ? cur[x - channels] : 0
        const up = prev[x]
        const upLeft = x >= channels ? prev[x - channels] : 0
        let v = line[x]
        if (filter === 1) v += left
        else if (filter === 2) v += up
        else if (filter === 3) v += (left + up) >> 1
        else if (filter === 4) {
          const p = left + up - upLeft
          const pa = Math.abs(p - left)
          const pb = Math.abs(p - up)
          const pc = Math.abs(p - upLeft)
          v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
        }
        cur[x] = v & 0xff
      }
      prev = cur
    }
    return { width, height, channels, data: out }
  }

  const pixelDiff = (bufA, bufB) => {
    const A = decodePng(bufA)
    const B = decodePng(bufB)
    if (A.width !== B.width || A.height !== B.height || A.channels !== B.channels) {
      return { comparable: false, reason: `尺寸不同 ${A.width}x${A.height} vs ${B.width}x${B.height}` }
    }
    let maxDelta = 0
    let over = 0
    for (let y = 0; y < A.height; y++) {
      for (let x = 0; x < A.width; x++) {
        const p = (y * A.width + x) * A.channels
        let d = 0
        for (let c = 0; c < 3; c++) {
          const dv = Math.abs(A.data[p + c] - B.data[p + c])
          if (dv > d) d = dv
        }
        if (d > maxDelta) maxDelta = d
        if (d > tolDelta) over++
      }
    }
    return {
      comparable: true,
      maxDelta,
      over,
      overRatio: over / (A.width * A.height),
    }
  }

  const identical = []
  const noise = []
  const real = []
  for (const [k, sa] of ma) {
    const sb = mb.get(k)
    if (!sb) {
      real.push(`缺失：${k}（B 里没有）`)
      continue
    }
    if (sa.sha256 === sb.sha256) {
      identical.push(k)
      continue
    }
    let detail
    try {
      const d = pixelDiff(
        await readFile(path.join(dirOf(aPath), sa.file)),
        await readFile(path.join(dirOf(bPath), sb.file)),
      )
      detail = d.comparable
        ? `maxDelta=${d.maxDelta} 超阈值像素=${d.over}（${(d.overRatio * 100).toFixed(4)}%）`
        : d.reason
      if (d.comparable && d.maxDelta <= tolDelta && d.overRatio <= tolRatio) {
        noise.push(`${k}：${detail}`)
        continue
      }
    } catch (e) {
      detail = `像素比对失败：${e.message}`
    }
    real.push(`hash 不一致：${k}  ${detail}\n  A=${sa.sha256}\n  B=${sb.sha256}`)
  }
  for (const k of mb.keys()) if (!ma.has(k)) real.push(`多出：${k}（A 里没有）`)

  console.log(`A=${aPath}（${a.screens.length} 张） B=${bPath}（${b.screens.length} 张）`)
  console.log(`chrome A=${a.chrome?.version ?? '未知'} B=${b.chrome?.version ?? '未知'}`)
  console.log(`容差：maxDelta ≤ ${tolDelta} 且超阈值像素占比 ≤ ${(tolRatio * 100).toFixed(3)}%`)
  console.log(`hash 完全一致：${identical.length} / ${ma.size}`)
  if (noise.length) {
    console.log(`渲染噪声（判为通过）：${noise.length}`)
    for (const n of noise) console.log(`  ~ ${n}`)
  }
  if (real.length === 0) {
    console.log('✅ 两次连跑一致（hash 相同或差异在容差内）')
    process.exit(0)
  }
  console.log(`❌ ${real.length} 处真实不一致：`)
  for (const p of real) console.log(`  ${p}`)
  process.exit(1)
}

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
  { name: 'mobile-375', width: 375, height: 812, mobile: true, scale: 1 },
  { name: 'tablet-768', width: 768, height: 1024, mobile: true, scale: 1 },
].filter((v) => !onlyViewports || onlyViewports.includes(v.name))

// 截图前注入：动画/过渡压成 0 秒并落在终态，保证两次连跑的像素一致。
const FREEZE_CSS =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;' +
  'animation-iteration-count:1!important;transition-duration:0s!important;' +
  'transition-delay:0s!important;scroll-behavior:auto!important}'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    // 固定文字与色彩渲染，减少两次截图之间的亚像素抖动
    '--disable-lcd-text',
    '--font-render-hinting=none',
    '--force-color-profile=srgb',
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
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()

  // 页面里有 Math.random（示例问题、灵数滚动），不固定种子的话每次打开内容不同，
  // hash 必然对不上。这里给每个新文档换一个固定种子的 PRNG（mulberry32）。
  if (seedRandom) {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        let s = 20261201
        Math.random = () => {
          s = (s + 0x6d2b79f5) | 0
          let t = Math.imul(s ^ (s >>> 15), 1 | s)
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
      })()`,
    })
  }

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

      // 等内容真正稳定：main 文本长度 + DOM 节点数连续 3 次不变。
      // 只等「main 有字」不够——社区页先渲染骨架屏/空态（22 字），数据到了才变 392 字，
      // 两次连跑就会一张是空态一张是列表。最多等 ~9s，带时钟/轮播的页面会超时后照截。
      let lastSig = ''
      let stable = 0
      for (let i = 0; i < 60; i++) {
        const sig = await evaluate(`(() => {
          const m = document.querySelector('main')
          return (m ? m.textContent.trim().length : -1) + '|' + document.querySelectorAll('*').length
        })()`)
        if (sig === lastSig && !sig.startsWith('-1|')) stable += 1
        else {
          stable = 0
          lastSig = sig
        }
        if (stable >= 3) break
        await sleep(150)
      }

      if (freezeAnimations) {
        await evaluate(`(() => {
          if (document.getElementById('__baseline_freeze')) return true
          const s = document.createElement('style')
          s.id = '__baseline_freeze'
          s.textContent = ${JSON.stringify(FREEZE_CSS)}
          document.head.appendChild(s)
          return true
        })()`)
        await sleep(250)
      }

      // 等图片真正解码完：否则「同一页面两次截图差几张像素」这种抖动查不出来源。
      await evaluate(`(async () => {
        const imgs = Array.from(document.images)
        await Promise.all(imgs.map((img) => (img.complete
          ? Promise.resolve()
          : new Promise((r) => {
              img.addEventListener('load', r, { once: true })
              img.addEventListener('error', r, { once: true })
              setTimeout(r, 3000)
            }))))
        await Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => true) : true)))
        return true
      })()`)
      await sleep(200)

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
          images: document.images.length,
          imagesPending: Array.from(document.images).filter((i) => !i.complete).length,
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
      const png = Buffer.from(shot.data, 'base64')
      const sha256 = createHash('sha256').update(png).digest('hex')
      await writeFile(path.join(outDir, file), png)

      report.push({
        viewport: vp.name,
        viewportSize: `${vp.width}x${vp.height}`,
        route: route.name,
        path: route.path,
        url,
        file,
        sha256,
        capturedAt: new Date().toISOString(),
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
    chrome: {
      version: version.Browser,
      userAgent: version['User-Agent'],
      executable: CHROME,
    },
    animationsFrozen: freezeAnimations,
    randomSeeded: seedRandom,
    viewports: VIEWPORTS.map((v) => `${v.name} ${v.width}x${v.height}`),
    routes: ROUTES.map((r) => r.path),
    seedRecordId: SEED_RECORD_ID,
    note:
      '仅在浏览器内播种一条本地记录以渲染结果页；未调用任何写接口。' +
      (freezeAnimations
        ? ' 截图前已把动画/过渡压成 0 秒并落在终态（--no-freeze 可关闭），以保证两次连跑 sha256 一致。'
        : ' 本次未冻结动画，sha256 可能随动画相位变化。'),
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
