import { spawn } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const shots = path.join(dir, 'shots')
await mkdir(shots, { recursive: true })

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 19344
const url = (query = '') => `file:///${dir.replaceAll('\\', '/')}/index.html${query}`

const chrome = spawn(
  CHROME,
  [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--hide-scrollbars',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(dir, '.chrome-profile-cdp')}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

const reports = { errors: [], console: [], layouts: [], skins: [], interaction: {}, a11y: [] }

let ws
try {
  let tabs
  for (let i = 0; i < 80; i += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      if (tabs.some((t) => t.type === 'page')) break
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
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
    if (m.id) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
      return
    }
    if (m.method === 'Runtime.exceptionThrown') {
      reports.errors.push(m.params.exceptionDetails?.exception?.description ?? 'exception')
    }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      reports.console.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '))
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id
      pending.set(n, { resolve, reject })
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text)
    return out.result.value
  }

  await send('Page.enable')
  await send('Runtime.enable')

  const shot = async (name, fullPage = false) => {
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: fullPage })
    await writeFile(path.join(shots, `${name}.png`), Buffer.from(image.data, 'base64'))
  }

  const setSkin = (skin) => evaluate(`document.querySelector('.skins__btn[data-skin="${skin}"]').click()`)
  const setPage = (page) =>
    evaluate(`document.querySelector('[data-page-tab="${page}"]').click(); true`)

  const viewports = [
    { name: 'mobile', width: 390, height: 844, mobile: true },
    { name: 'tablet', width: 768, height: 1024, mobile: true },
    { name: 'desktop', width: 1440, height: 900, mobile: false },
  ]
  const skins = ['qinglan', 'zhusha', 'yehang']
  const pages = ['home', 'cast', 'result']

  for (const vp of viewports) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    })
    await send('Page.navigate', { url: url('?capture=1') })
    await new Promise((r) => setTimeout(r, 260))
    await evaluate('document.fonts.ready.then(() => true)')

    for (const skin of skins) {
      await setSkin(skin)
      for (const page of pages) {
        await setPage(page)
        await new Promise((r) => setTimeout(r, 120))
        const layout = await evaluate(`(() => {
          const doc = document.documentElement
          const overflowing = [...document.querySelectorAll('body *')]
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1)
            })
            .slice(0, 6)
            .map((el) => el.tagName.toLowerCase() + '.' + (el.className || '').toString().split(' ')[0])
          return {
            scrollWidth: doc.scrollWidth,
            innerWidth,
            height: doc.scrollHeight,
            overflowing,
            heading: document.querySelector('main .page-body:not([hidden]) h1')?.textContent?.trim().slice(0, 24),
          }
        })()`)
        const bad = layout.scrollWidth > vp.width + 1 || layout.overflowing.length > 0
        if (bad) reports.layouts.push({ viewport: vp.name, skin, page, ...layout })
        if (vp.name !== 'tablet') await shot(`${vp.name}-${skin}-${page}`, true)
      }
    }
  }

  /* ---------- 交互：起卦 → 推演 → 解读 ---------- */
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await send('Page.navigate', { url: url('?capture=1&interaction=1') })
  await new Promise((r) => setTimeout(r, 260))
  await setPage('cast')

  reports.interaction.empty = await evaluate(`(() => {
    document.getElementById('cast-form').requestSubmit()
    return document.getElementById('cast-error').textContent
  })()`)

  reports.interaction.filled = await evaluate(`(() => {
    const f = document.getElementById('cast-form')
    f.a.value = '365'; f.b.value = '248'; f.c.value = '635'
    document.querySelector('textarea.question').value = '这段感情，还要不要继续？'
    f.requestSubmit()
    return { page: document.body.dataset.page, thinking: !document.getElementById('thinking').hidden, readingHidden: document.getElementById('reading-grid').hidden }
  })()`)

  await new Promise((r) => setTimeout(r, 3000))
  reports.interaction.afterWait = await evaluate(`({
    thinking: !document.getElementById('thinking').hidden,
    readingHidden: document.getElementById('reading-grid').hidden,
    sections: document.querySelectorAll('#reading-grid .section-read').length,
    badge: document.getElementById('reading-badge').textContent,
  })`)
  await shot('mobile-result-after-reading', true)

  /* ---------- 外观切换后的一致性 ---------- */
  for (const skin of skins) {
    await setSkin(skin)
    await new Promise((r) => setTimeout(r, 420)) // 等颜色过渡结束，否则读到中间帧
    reports.skins.push(
      await evaluate(`(() => {
        const cs = getComputedStyle(document.body)
        const root = getComputedStyle(document.documentElement)
        const btn = document.querySelector('.skins__btn[aria-pressed="true"]')
        return {
          skin: document.documentElement.dataset.appearance,
          paper: root.getPropertyValue('--paper').trim(),
          accent: root.getPropertyValue('--accent').trim(),
          bg: cs.backgroundColor,
          color: cs.color,
          pressed: btn?.dataset.skin,
        }
      })()`),
    )
  }

  /* ---------- 轻量 a11y：可访问名 + 对比度 + 标题层级（逐页） ---------- */
  for (const page of pages) {
    await setPage(page)
    await new Promise((r) => setTimeout(r, 220))
    const pageA11y = await evaluate(`(() => {
    const issues = []
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
    const all = [...document.querySelectorAll('main *')].filter(shown)
    const nameless = all.filter((el) => {
      if (!['BUTTON', 'A'].includes(el.tagName)) return false
      const text = (el.textContent || '').trim()
      return !text && !el.getAttribute('aria-label') && !el.getAttribute('title')
    })
    if (nameless.length) issues.push('no accessible name: ' + nameless.map((el) => el.className).join(','))

    const labels = all.filter((el) => {
      if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return false
      return !el.getAttribute('aria-label') && !el.closest('label')?.textContent?.trim()
    })
    if (labels.length) issues.push('form control without label: ' + labels.map((el) => el.name || el.className).join(','))

    const headings = all.filter((el) => /^H[1-6]$/.test(el.tagName))
    const levels = headings.map((h) => Number(h.tagName[1]))
    for (let i = 1; i < levels.length; i += 1) {
      if (levels[i] - levels[i - 1] > 1) { issues.push('heading level jump: h' + levels[i - 1] + ' -> h' + levels[i]); break }
    }
    const h1 = headings.filter((h) => h.tagName === 'H1').length
    if (h1 !== 1) issues.push('visible h1 count=' + h1)

    // 对比度：正文色 vs 页面底
    const parse = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number)
    const lum = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a, b) => {
      const [x, y] = [lum(parse(a)), lum(parse(b))].sort((m, n) => n - m)
      return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100
    }
    const bodyStyle = getComputedStyle(document.body)
    const pageBg = getComputedStyle(document.querySelector('.paper-edge')).backgroundColor
    const bodyRatio = ratio(bodyStyle.color, pageBg)
    if (bodyRatio < 4.5) issues.push('body contrast ' + bodyRatio)

    const muted = all.find((el) => el.classList.contains('section-date')) || all.find((el) => el.classList.contains('form-hint'))
    const mutedRatio = muted ? ratio(getComputedStyle(muted).color, pageBg) : null
    if (mutedRatio && mutedRatio < 3) issues.push('muted text contrast ' + mutedRatio)

    const accent = all.find((el) => el.classList.contains('eyebrow'))
    const accentRatio = accent ? ratio(getComputedStyle(accent).color, pageBg) : null
    if (accentRatio && accentRatio < 3) issues.push('accent text contrast ' + accentRatio)

    return { issues, bodyRatio, mutedRatio, accentRatio }
  })()`)
    reports.a11y.push({ page, ...pageA11y })
  }

  await writeFile(path.join(dir, 'checks.json'), JSON.stringify(reports, null, 2))
  console.log(JSON.stringify(reports, null, 2))
  await send('Browser.close').catch(() => {})
} finally {
  ws?.close()
  chrome.kill()
}

