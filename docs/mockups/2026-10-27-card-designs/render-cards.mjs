import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'file:///C:/Users/%E9%BD%90/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp/dist/index.mjs'

const out = dirname(fileURLToPath(import.meta.url))
const root = resolve(out, '../../..')
const data = JSON.parse(readFileSync(join(root, 'src/data/hexagrams.json'), 'utf8'))
const main = data.find((h) => h.id === 53)
const changed = data.find((h) => h.id === 20)
const question = '想调整工作方向，怎样把握节奏？'
const summary = '以渐进的方式调整方向，先验证新机会，再决定是否投入。眼下更值得做的是看清岗位、团队与资源，而不是急于给自己一个答案。'
const fullText = readFileSync(join(out, 'sample-reading.md'), 'utf8')
const serif = 'STSong, SimSun, serif'
const sans = 'Microsoft YaHei, PingFang SC, sans-serif'
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function text(value, x, y, size, color, extra = '') {
  return `<text x="${x}" y="${y}" font-family="${serif}" font-size="${size}" fill="${color}" ${extra}>${xml(value)}</text>`
}
function label(value, x, y, size, color, extra = '') {
  return `<text x="${x}" y="${y}" font-family="${sans}" font-size="${size}" fill="${color}" ${extra}>${xml(value)}</text>`
}
function wrap(value, width) {
  const lines = []
  let line = '', units = 0
  for (const ch of value) {
    if (ch === '\n') { if (line) lines.push(line); line = ''; units = 0; continue }
    const next = /[\u0000-\u00ff]/u.test(ch) ? 0.55 : 1
    if (units + next > width && line && !/[，。！？；：、）】》”’]/u.test(ch)) { lines.push(line); line = ''; units = 0 }
    line += ch; units += next
  }
  if (line) lines.push(line)
  return lines
}
function paragraph(value, x, y, size, color, width = 24, step = 60) {
  return wrap(value, width).map((line, i) => text(line, x, y + i * step, size, color)).join('')
}
function glyph(hex, cx, top, width, step, thickness, ink, accent, marked = false, markerLabel = '动') {
  const gap = width * 0.145
  return [...hex.binaryCode].reverse().map((bit, i) => {
    const position = 6 - i, y = top + i * step
    const active = marked && position === 3
    const color = active ? accent : ink
    const segments = bit === '1'
      ? `<rect x="${cx - width / 2}" y="${y}" width="${width}" height="${thickness}" fill="${color}"/>`
      : `<rect x="${cx - width / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${color}"/><rect x="${cx + gap / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${color}"/>`
    const marker = active ? `<circle cx="${cx + width / 2 + 25}" cy="${y + thickness / 2}" r="7" fill="${accent}"/>${label(markerLabel, cx + width / 2 + 43, y + thickness / 2 + 10, 26, accent)}` : ''
    return `<g data-position="${position}" data-type="${bit === '1' ? 'yang' : 'yin'}">${segments}${marker}</g>`
  }).join('')
}
const svg = (body, height = 1440) => `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 0 1080 ${height}">${body}</svg>`
const rule = (y, color, x = 72, width = 936, weight = 1) => `<path d="M${x} ${y}h${width}" fill="none" stroke="${color}" stroke-width="${weight}"/>`
const center = 'text-anchor="middle"'
const specs = [
  { id: 'a', name: '青岚手札', desc: '一卦一页，主卦突出；留白、纸感、安静。', bg: '#f4f1e8', ink: '#304c3f', muted: '#637061', accent: '#a34c3c' },
  { id: 'b', name: '朱印档案', desc: '本变卦等重对照；信息清楚，像一张可收藏的卦例签。', bg: '#fbf5e9', ink: '#332e28', muted: '#70604e', accent: '#a33a2e' },
  { id: 'c', name: '夜航观象', desc: '深色观测图；本变卦与动爻形成明确的变化关系。', bg: '#10262b', ink: '#e4d7b1', muted: '#b2c3bc', accent: '#ffb395' },
]
const samples = {
  a: `<rect width="1080" height="1440" fill="#f4f1e8"/>
    <rect x="30" y="30" width="1020" height="1380" fill="none" stroke="#627563" stroke-width="1.3"/>
    ${label('易 象 阁', 72, 100, 32, '#304c3f', 'letter-spacing="7"')}
    ${label('一 卦 · 一 念', 1008, 100, 27, '#637061', 'text-anchor="end" letter-spacing="4"')}
    ${rule(136, '#a7ac98')}
    ${label('此 刻 所 问', 72, 212, 27, '#637061', 'letter-spacing="4"')}
    ${text(question, 72, 276, 43, '#304c3f')}
    <path d="M72 703Q250 638 430 662T790 657T1008 693M72 736Q300 680 530 713T1008 722" fill="none" stroke="#899b84" stroke-width="1.4" opacity=".35"/>
    ${glyph(main, 290, 384, 270, 48, 23, '#304c3f', '#a34c3c', true)}
    ${text('渐', 729, 626, 246, '#304c3f', center)}
    ${label('循 序 而 进', 730, 699, 30, '#637061', center)}
    ${text('第 53 卦 · 风山渐', 290, 756, 38, '#304c3f', center)}
    ${rule(819, '#a7ac98')}
    ${label('解读摘要 · AI 参考', 72, 875, 27, '#637061')}
    ${text('先验证，再投入。', 72, 945, 56, '#304c3f')}
    ${paragraph(summary, 72, 1010, 37, '#304c3f', 24, 56)}
    ${glyph(changed, 126, 1220, 108, 17, 9, '#637061', '#a34c3c')}
    ${text('九三动  →  第 20 卦 · 风地观', 230, 1256, 34, '#304c3f')}
    ${label('从渐进，转向观察。', 230, 1306, 28, '#637061')}
    ${rule(1340, '#a7ac98')}
    ${label('2026.10.27  /  三数起卦', 72, 1382, 26, '#637061')}
    ${label('易学文化 · 自我观照', 1008, 1382, 25, '#637061', 'text-anchor="end"')}`,
  b: `<rect width="1080" height="1440" fill="#fbf5e9"/>
    <rect width="18" height="1440" fill="#a33a2e"/>
    <rect x="65" y="54" width="63" height="63" rx="3" fill="#a33a2e"/>
    ${text('易', 96, 100, 43, '#fbf5e9', center)}
    ${label('易象阁 · 卦例签', 153, 99, 30, '#332e28', 'letter-spacing="3"')}
    ${label('NO. 053 / 020', 1008, 99, 28, '#70604e', 'text-anchor="end"')}
    ${text('渐而后观', 66, 275, 125, '#332e28', 'letter-spacing="10"')}
    ${label('渐进有序   /   审势而行', 72, 344, 32, '#70604e', 'letter-spacing="3"')}
    ${rule(386, '#332e28', 66, 948, 3)}
    <rect x="66" y="428" width="948" height="452" fill="none" stroke="#8c7d65"/>
    <path d="M540 428V880" stroke="#8c7d65"/>
    ${label('本 卦 / 053', 288, 481, 27, '#70604e', center)}
    ${label('变 卦 / 020', 780, 481, 27, '#70604e', center)}
    ${glyph(main, 288, 531, 214, 40, 20, '#332e28', '#a33a2e', true)}
    ${glyph(changed, 780, 531, 214, 40, 20, '#332e28', '#a33a2e', true, '变')}
    <circle cx="540" cy="648" r="32" fill="#fbf5e9" stroke="#8c7d65"/>
    <path d="M523 648h32m-11-10 11 10-11 10" stroke="#a33a2e" stroke-width="3" fill="none"/>
    ${text('风山渐', 288, 831, 48, '#332e28', center)}
    ${text('风地观', 780, 831, 48, '#332e28', center)}
    <rect x="394" y="912" width="292" height="53" fill="#a33a2e"/>
    ${label('九 三 动 · 由 渐 入 观', 540, 948, 26, '#fbf5e9', center)}
    ${label('此刻所问', 72, 1022, 27, '#a33a2e')}
    ${text(question, 72, 1082, 41, '#332e28')}
    ${label('解读摘要 · AI 参考', 72, 1150, 27, '#70604e')}
    ${paragraph(summary, 72, 1210, 37, '#332e28', 24, 55)}
    ${rule(1340, '#332e28', 66, 948)}
    ${label('2026.10.27', 72, 1382, 28, '#70604e')}
    ${label('记 一 时 所 思 · 留 日 后 回 看', 1008, 1382, 25, '#70604e', 'text-anchor="end"')}`,
  c: `<rect width="1080" height="1440" fill="#10262b"/>
    <defs><pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0V60" fill="none" stroke="#294348" stroke-width=".6"/></pattern></defs>
    <rect x="30" y="370" width="1020" height="600" fill="url(#grid)" opacity=".5"/>
    <g fill="none" stroke="#698584" opacity=".24"><circle cx="540" cy="652" r="315"/><circle cx="540" cy="652" r="360"/><path d="M130 652h820M540 292v720"/></g>
    ${label('易 象 阁 / 夜 航 观 象', 72, 99, 29, '#e4d7b1', 'letter-spacing="4"')}
    <circle cx="985" cy="88" r="13" fill="none" stroke="#e4d7b1" stroke-width="2"/>
    <circle cx="985" cy="88" r="4" fill="#ffb395"/>
    ${text('在变化里，', 72, 228, 76, '#e4d7b1')}
    ${text('找到自己的坐标。', 72, 323, 76, '#e4d7b1')}
    ${label('本卦 / 053', 294, 444, 28, '#b2c3bc', center)}
    ${label('变卦 / 020', 786, 444, 28, '#b2c3bc', center)}
    ${glyph(main, 294, 507, 214, 45, 22, '#e4d7b1', '#ffb395', true)}
    ${glyph(changed, 786, 507, 214, 45, 22, '#e4d7b1', '#ffb395', true, '变')}
    <path d="M486 631h108m-16-14 16 14-16 14" stroke="#ffb395" stroke-width="2" fill="none"/>
    ${text('风山渐', 294, 860, 54, '#e4d7b1', center)}
    ${text('风地观', 786, 860, 54, '#e4d7b1', center)}
    <rect x="333" y="915" width="414" height="59" rx="29.5" fill="#1b373b" stroke="#5a7776"/>
    <circle cx="382" cy="944" r="5" fill="#ffb395"/>
    ${label('九三动 · 由渐入观', 566, 955, 30, '#e4d7b1', center)}
    ${label('此刻所问', 72, 1030, 27, '#b2c3bc')}
    ${text(question, 72, 1094, 41, '#e4d7b1')}
    ${label('解读摘要 · AI 参考', 72, 1165, 27, '#b2c3bc')}
    ${paragraph(summary, 72, 1222, 37, '#e4d7b1', 24, 54)}
    ${rule(1354, '#5a7776')}
    ${label('2026.10.27', 72, 1398, 28, '#b2c3bc')}
    ${label('把一时的领悟，留给以后的自己。', 1008, 1398, 25, '#b2c3bc', 'text-anchor="end"')}`,
}
const sections = fullText.split(/^##\s+/m).slice(1).map((block) => {
  const newline = block.indexOf('\n')
  return { title: block.slice(0, newline).trim(), body: block.slice(newline + 1).trim().replace(/\*\*(.+?)\*\*/g, '$1') }
})
for (const spec of specs) {
  const portrait = svg(samples[spec.id])
  writeFileSync(join(out, `card-${spec.id}.svg`), portrait)
  await sharp(Buffer.from(portrait)).png().toFile(join(out, `card-${spec.id}.png`))
  let y = 1550
  const parts = [label('完整解读 · AI 测试示例', 72, y, 34, spec.muted)]
  y += 95
  for (const section of sections) {
    parts.push(text(section.title, 72, y, 48, spec.ink))
    y += 72
    const lines = wrap(section.body, 24)
    parts.push(paragraph(section.body, 72, y, 37, spec.ink, 24, 60))
    y += lines.length * 60 + 64
  }
  parts.push(rule(y - 10, spec.muted), label('易学文化研究与自我反思 · 非现实决策的唯一依据', 72, y + 45, 29, spec.muted))
  const height = y + 100
  const long = svg(`<rect width="1080" height="${height}" fill="${spec.bg}"/><g>${samples[spec.id]}</g>${parts.join('')}`, height)
  writeFileSync(join(out, `card-${spec.id}-full.svg`), long)
  await sharp(Buffer.from(long)).png().toFile(join(out, `card-${spec.id}-full.png`))
}
const combined = await sharp({ create: { width: 3440, height: 1580, channels: 4, background: '#e8e7df' } }).composite(await Promise.all(specs.map(async (s, i) => ({ input: await sharp(join(out, `card-${s.id}.png`)).resize(1000, 1333).toBuffer(), top: 160, left: 110 + i * 1110 })))).png().toBuffer()
const topLabels = svg(specs.map((s, i) => label(`${s.id.toUpperCase()} · ${s.name}`, 110 + i * 1110, 100, 43, '#30453a')).join(''), 1580).replace('width="1080"', 'width="3440"').replace('viewBox="0 0 1080', 'viewBox="0 0 3440')
await sharp(combined).composite([{ input: Buffer.from(topLabels), top: 0, left: 0 }]).png().toFile(join(out, 'comparison.png'))
const articles = specs.map((s) => `<article id="design-${s.id}"><header><span>${s.id.toUpperCase()}</span><div><h2>${s.name}</h2><p>${s.desc}</p></div></header><a href="card-${s.id}.png" target="_blank" class="artwork" aria-label="放大${s.name}"><img src="card-${s.id}.png" alt="${s.name}卦卡设计" width="1080" height="1440"/></a><footer><a href="card-${s.id}.png" download>下载摘要卡</a><a href="card-${s.id}-full.png" download>下载完整解读长图</a></footer></article>`).join('')
writeFileSync(join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>易象阁 · 收藏卦卡设计对照</title><style>*{box-sizing:border-box}body{margin:0;background:#ecece4;color:#2c4137;font:15px/1.7 "Microsoft YaHei",sans-serif}main{max-width:1420px;margin:auto;padding:48px 28px 64px}.eyebrow{font-size:12px;letter-spacing:3px}h1{font:38px/1.5 SimSun,serif;margin:10px 0}p{margin:0;color:#59685d}.notice{margin:24px 0;padding:16px 20px;border:1px solid #a7b2a4;background:#f7f7f0}.designs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}article header{display:flex;gap:13px;min-height:124px;padding:18px 0}header>span{font:28px/1.4 Georgia,serif;color:#8b4331}h2{font:23px/1.4 SimSun,serif;margin:0 0 8px}header p{font-size:13px}.artwork{display:block;box-shadow:0 12px 28px #243e2b16}img{display:block;width:100%;height:auto}article footer{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}a{color:inherit}footer a{padding:10px 14px;border:1px solid #a9b4a8;text-decoration:none;min-height:44px;border-radius:3px}footer a:first-child{background:#304c3f;color:#fff;border-color:#304c3f}.explanation{margin-top:44px;padding-top:24px;border-top:1px solid #b5bcb0}.explanation p{margin:8px 0}.explanation strong{color:#2c4137}a:focus-visible{outline:3px solid #a34c3c;outline-offset:5px}@media(max-width:900px){.designs{grid-template-columns:1fr;max-width:520px;margin:auto}main{padding:30px 18px}h1{font-size:30px}article header{min-height:100px}}</style><main><div class="eyebrow">ORIX STUDIO / 2026.10.27</div><h1>收藏卦卡，三种新方向。</h1><p>同一卦例、同一份摘要；比较排版、信息层级和视觉气质。点击图片可放大。</p><div class="notice">示例：风山渐 · 九三动 → 风地观。情境及日期均为设计示例。<br>摘要卡为 1080 × 1440；完整解读长图保留六节正文，按文字内容增加高度。</div><div class="designs">${articles}</div><div class="explanation"><h2>摘要看重点，长图留完整。</h2><p><strong>摘要卡：</strong>保留所问、本卦、动爻、变卦和短摘要，适合快速回看。</p><p><strong>完整解读长图：</strong>同一版式向下续排六节正文，字号不缩小，正文不截断。下载后可在手机中放大阅读。</p><p>当前为设计对照稿，尚未替换网站的正式下载样式。</p></div></main></html>`)
console.log(JSON.stringify({ output: out, main: main.name, changed: changed.name, sections: sections.length, designs: specs.map((s) => s.name) }))
