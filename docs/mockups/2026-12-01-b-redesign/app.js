/* ==========================================================================
   样稿交互（不联网、不写存储，除外观偏好）
   - 六爻：把 bottom-to-top 的二进制铺成爻线
   - 外观：切 <html data-appearance>，并记住选择
   - 页面：样稿内的三个页面切换
   - 起卦表单：校验 + 演示结果 + 推演/解读两态
   ========================================================================== */

const YAO_MOVING = {
  '011000': 5, // 地风升，六五动
  '011010': 0,
}

/** 把 "011000" 渲染成六条爻线（binary[0] 是初爻，显示在最下） */
function renderYao(host) {
  const binary = host.closest('[data-binary]')?.dataset.binary
  if (!binary || binary.length !== 6) return

  const wrap = document.createElement('div')
  wrap.className = 'yao-stack'
  const moving = Number(host.closest('[data-binary]')?.dataset.moving ?? -1)

  for (let i = 0; i < 6; i += 1) {
    const line = document.createElement('div')
    line.className = 'yao' + (binary[i] === '0' ? ' yao--yin' : '')
    if (i + 1 === moving) line.classList.add('yao--moving')
    line.setAttribute('data-line', String(i + 1))
    wrap.appendChild(line)
  }

  host.appendChild(wrap)
}

document.querySelectorAll('[data-yao]').forEach(renderYao)

/* ---------- 外观 ---------- */
const SKIN_KEY = 'mockup:appearance'

function applySkin(id, persist = true) {
  if (!['qinglan', 'zhusha', 'yehang'].includes(id)) return
  document.documentElement.dataset.appearance = id
  document.querySelectorAll('.skins__btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.skin === id))
  })
  if (persist) {
    try {
      localStorage.setItem(SKIN_KEY, id)
    } catch {
      /* 样稿允许失败 */
    }
  }
}

document.querySelectorAll('.skins__btn').forEach((btn) => {
  btn.addEventListener('click', () => applySkin(btn.dataset.skin))
})

try {
  const saved = localStorage.getItem(SKIN_KEY)
  if (saved) applySkin(saved, false)
} catch {
  /* ignore */
}

/* ---------- 页面切换 ---------- */
if (new URLSearchParams(location.search).has('capture')) {
  document.body.dataset.capture = '1'
}

function showPage(id) {
  document.body.dataset.page = id
  document.querySelectorAll('[data-page-tab]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.pageTab === id))
  })
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' })
}

document.querySelectorAll('[data-page-tab]').forEach((btn) => {
  btn.addEventListener('click', () => showPage(btn.dataset.pageTab))
})

document.querySelectorAll('[data-goto]').forEach((el) => {
  el.addEventListener('click', (event) => {
    event.preventDefault()
    showPage(el.dataset.goto)
  })
})

document.querySelectorAll('a[href="#"]').forEach((el) => {
  el.addEventListener('click', (event) => event.preventDefault())
})

/* ---------- 提示 ---------- */
const toast = document.getElementById('toast')
let toastTimer = 0

function showToast(text) {
  if (!toast) return
  toast.textContent = text
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.hidden = true
  }, 2000)
}

document.querySelectorAll('[data-demo]').forEach((el) => {
  el.addEventListener('click', () => showToast(`${el.dataset.demo} · 样稿演示，不会真的执行`))
})

/* ---------- 示例问题 ---------- */
document.querySelectorAll('.example').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.querySelector('textarea.question')
    if (input) {
      input.value = btn.dataset.example
      input.focus()
    }
  })
})

/* ---------- 起卦 ---------- */
const form = document.getElementById('cast-form')
const errorBox = document.getElementById('cast-error')

form?.addEventListener('submit', (event) => {
  event.preventDefault()
  const data = new FormData(form)
  const a = Number(data.get('a'))
  const b = Number(data.get('b'))
  const c = Number(data.get('c'))
  const question = String(data.get('question') ?? '').trim()

  const valid = (n) => Number.isFinite(n) && n >= 1 && n <= 999
  if (!valid(a) || !valid(b) || !valid(c)) {
    errorBox.textContent = '三个数都要填，且在 1 – 999 之间。'
    return
  }
  if (question.length < 2) {
    errorBox.textContent = '先写一句想问的事，再起卦。'
    return
  }

  errorBox.textContent = ''
  showPage('result')
  replayReading()
})

/* ---------- 结果页：推演 → 解读 ---------- */
const thinking = document.getElementById('thinking')
const readingGrid = document.getElementById('reading-grid')
const badge = document.getElementById('reading-badge')
let demoTimer = 0

function replayReading() {
  if (!thinking || !readingGrid) return
  clearTimeout(demoTimer)
  thinking.hidden = false
  readingGrid.hidden = true
  if (badge) badge.textContent = '推演中 · 正在衡定动爻'

  demoTimer = window.setTimeout(() => {
    thinking.hidden = true
    readingGrid.hidden = false
    if (badge) {
      badge.textContent = '已生成 · 六段'
      badge.classList.remove('badge--live')
    }
  }, 2600)
}

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const group = chip.parentElement
    if (!group) return
    group.querySelectorAll('.chip').forEach((item) => item.setAttribute('aria-pressed', 'false'))
    chip.setAttribute('aria-pressed', 'true')
  })
})
