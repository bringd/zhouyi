// 第三轮设计稿。只生成本目录的预览与图片，不调用 AI 或保存真实卦例。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'file:///C:/Users/%E9%BD%90/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp/dist/index.mjs'

const out = dirname(fileURLToPath(import.meta.url))
const root = resolve(out, '../../..')
const content = JSON.parse(readFileSync(join(out, 'content-v3.json'), 'utf8'))
const data = JSON.parse(readFileSync(join(root, 'src/data/hexagrams.json'), 'utf8'))
const { example, collection, sharing } = content
const main = data.find((h) => h.id === example.mainId)
const changed = data.find((h) => h.id === example.changedId)
const moving = main.yaoLines[example.movingLine - 1]
const flipped = [...main.binaryCode]
flipped[example.movingLine - 1] = flipped[example.movingLine - 1] === '1' ? '0' : '1'
if (flipped.join('') !== changed.binaryCode || example.numbers[0] % 8 !== main.lowerTrigramId || example.numbers[1] % 8 !== main.upperTrigramId || example.numbers[2] % 6 !== example.movingLine) throw new Error('Example hexagrams do not match')
const reading = readFileSync(join(out, 'collection-reading-v3.md'), 'utf8')
const sections = reading.split(/^##\s+/m).slice(1).map((block) => {
  const newline = block.indexOf('\n')
  return { title: block.slice(0, newline).trim(), body: block.slice(newline + 1).trim().replace(/\*\*(.+?)\*\*/g, '$1') }
})
const ink = '#30453a', muted = '#647263', red = '#a33a2e'
const center = 'text-anchor="middle"'
const xml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function text(value, x, y, size, color = ink, extra = '', font = 'STSong, SimSun, serif') {
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" fill="${color}" ${extra}>${xml(value)}</text>`
}
const sans = (value, x, y, size, color = muted, extra = '') => text(value, x, y, size, color, extra, 'Microsoft YaHei, PingFang SC, sans-serif')
const svg = (body, width = 1080, height = 1440) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`
function glyph(hex, cx, top, width = 214, step = 34, thickness = 17, marked = true) {
  const gap = width * .145
  return [...hex.binaryCode].reverse().map((bit, i) => {
    const position = 6 - i, y = top + i * step, active = marked && position === example.movingLine
    const fill = active ? red : ink
    const bars = bit === '1'
      ? `<rect x="${cx - width / 2}" y="${y}" width="${width}" height="${thickness}" fill="${fill}"/>`
      : `<rect x="${cx - width / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${fill}"/><rect x="${cx + gap / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${fill}"/>`
    const markX = cx + width / 2 + 20, markY = y + thickness / 2
    return `<g data-hexagram="${hex.id}" data-position="${position}" data-type="${bit === '1' ? 'yang' : 'yin'}">${bars}${active ? `<path d="M${markX} ${markY - 7}l7 7-7 7-7-7Z" fill="${red}"/>` : ''}</g>`
  }).join('')
}
const arrow = (x, y) => `<path d="M${x - 24} ${y}h48m-12-10 12 10-12 10" fill="none" stroke="${red}" stroke-width="3"/>`
const footer = () => `<path d="M72 1346h936" stroke="#b2bca8"/>${sans('易 象 阁', 72, 1393, 28, ink, 'letter-spacing="4"')}${sans('卦意趣读 · AI 解读改写示例', 1008, 1393, 26, muted, 'text-anchor="end"')}`
const pair = (top, compact = false) => compact
  ? `${glyph(main, 150, top, 112, 18, 9)}${text(main.name, 241, top + 61, 43)}${glyph(changed, 682, top, 112, 18, 9)}${text(changed.name, 775, top + 61, 43)}${arrow(540, top + 48)}`
  : `${glyph(main, 298, top)}${glyph(changed, 782, top)}${arrow(540, top + 85)}${text(main.name, 298, top + 245, 48, ink, center)}${text(changed.name, 782, top + 245, 48, ink, center)}`

const [a, b, c] = sharing
const bodies = [
  `<rect width="1080" height="1440" fill="#edf0dc"/>
  ${sans('今 日 卦 象 小 剧 场', 72, 104, 30, ink, 'letter-spacing="3"')}${sans(example.publicTopic, 1008, 104, 28, muted, 'text-anchor="end"')}
  <rect x="62" y="181" width="841" height="153" rx="22" fill="#fffdf4"/><path d="M117 334l-17 24 60-24" fill="#fffdf4"/>
  ${text(a.hook[0], 104, 285, 80)}
  <rect x="164" y="367" width="854" height="153" rx="22" fill="${ink}"/><path d="M940 520l26 23-4-23" fill="${ink}"/>
  ${text(a.hook[1], 201, 472, 74, '#fffdf4')}
  ${sans(a.takeaway, 540, 606, 39, ink, center)}
  ${pair(680)}${sans('本卦', 298, 646, 27, muted, center)}${sans('变卦', 782, 646, 27, muted, center)}
  ${sans('九三动', 540, 910, 29, red, center)}${sans(a.basis, 540, 1000, 30, muted, center)}
  <path d="M72 1054h936" stroke="#a7b59e"/>
  ${sans('给正在转型的我：', 72, 1123, 30)}${text(a.action, 72, 1209, 52)}${text(a.question, 72, 1292, 49)}${footer()}`,
  `<rect width="1080" height="1440" fill="#faf2e5"/><rect width="18" height="1440" fill="${red}"/>
  ${sans('换 方 向 前 的 小 提 醒', 72, 101, 30, red, 'letter-spacing="3"')}${sans('渐 · 九三动 → 观', 1008, 101, 28, ink, 'text-anchor="end"')}
  ${text(b.hook[0], 72, 241, 108)}${text(b.hook[1], 72, 372, 108)}${sans(b.takeaway, 72, 450, 41)}
  <rect x="72" y="498" width="936" height="349" fill="none" stroke="#cabb9f"/>${pair(543)}
  ${sans('渐 · 循序推进 / 九三 · 留退路 / 观 · 先核实', 540, 889, 30, muted, center)}
  ${b.actions.map((value, i) => `<circle cx="106" cy="${955 + i * 96}" r="31" fill="#f0ddc9"/>${sans(String(i + 1), 106, 967 + i * 96, 31, red, center)}${text(value, 163, 970 + i * 96, 40)}`).join('')}
  <path d="M72 1215h936" stroke="#cabb9f"/>${text(b.question, 72, 1300, 48)}${footer()}`,
  `<rect width="1080" height="1440" fill="#f4edda"/>
  ${sans('把 这 一 卦 写 给 自 己', 72, 103, 29, muted, 'letter-spacing="3"')}${sans('关于换方向', 1008, 103, 28, muted, 'text-anchor="end"')}
  ${text(c.hook[0], 72, 244, 104)}${text(c.hook[1], 72, 370, 104)}${sans(c.takeaway, 72, 460, 39)}
  <path d="M44 816Q188 630 383 708T716 586Q870 460 1036 536V890H44Z" fill="#d2d8b6"/>
  <path d="M44 875Q276 758 487 808T1036 691V903H44Z" fill="#b6c5a3"/>
  <path d="M104 847Q322 847 322 759T540 679Q701 676 784 561" fill="none" stroke="#6c7f60" stroke-width="4" stroke-dasharray="10 13"/>
  <circle cx="104" cy="847" r="12" fill="${red}"/><circle cx="540" cy="679" r="10" fill="#fff9ec" stroke="#6c7f60" stroke-width="3"/>
  <path d="M784 562v-89m0 47q-57-3-60-54 55-7 60 54m0-16q49-4 55-43-45-5-55 43" fill="#5f7c58" stroke="#5f7c58" stroke-width="3"/>
  ${text('渐', 916, 784, 154, '#6c8261', center)}${pair(965, true)}${sans('九三动', 540, 1074, 28, red, center)}
  ${sans(c.basis, 72, 1154, 36)}${text(c.question, 72, 1262, 55)}${footer()}`,
]

for (let i = 0; i < sharing.length; i++) {
  const body = svg(bodies[i])
  writeFileSync(join(out, `${sharing[i].id}.svg`), body)
  await sharp(Buffer.from(body)).png().toFile(join(out, `${sharing[i].id}.png`))
}
const labels = svg(sharing.map((s, i) => text(`${s.number} · ${s.name}`, 110 + i * 1110, 96, 39)).join(''), 3440, 1580)
await sharp({ create: { width: 3440, height: 1580, channels: 4, background: '#e9e9df' } }).composite([
  ...await Promise.all(sharing.map(async (s, i) => ({ input: await sharp(join(out, `${s.id}.png`)).resize(1000, 1333).toBuffer(), left: 110 + i * 1110, top: 160 }))),
  { input: Buffer.from(labels), left: 0, top: 0 },
]).png().toFile(join(out, 'content-comparison-v3.png'))

const cards = sharing.map((s) => `<article class="share-variant"><header><span>${s.number}</span><div><h3>${xml(s.name)}</h3><p>${xml(s.description)}</p></div></header><a class="artwork" href="${s.id}.png" target="_blank" aria-label="放大${xml(s.name)}"><img src="${s.id}.png" width="1080" height="1440" alt="${xml(s.name)}：${xml(s.hook.join(''))}"/></a><div class="downloads"><a href="${s.id}.png" download="易象阁-${xml(s.name)}-设计示例.png">下载这版示例</a></div></article>`).join('')
const fullReading = sections.map((s, i) => `<section class="reading-section" data-section="${xml(s.title)}"><div class="section-no">0${i + 1}</div><div><h3>${xml(s.title)}</h3><p>${xml(s.body)}</p></div></section>`).join('')
const recordPair = svg(`${pair(48)}${sans('本卦', 298, 22, 26, muted, center)}${sans('变卦', 782, 22, 26, muted, center)}${sans('九三动', 540, 272, 28, red, center)}`, 1080, 326)
const template = readFileSync(join(out, 'content-template.html'), 'utf8')
const values = {
  cards,
  question: xml(example.question),
  collectionTitle: xml(collection.title),
  recap: xml(collection.recap),
  action: xml(collection.action),
  fullReading,
  recordPair,
  mainJudgement: xml(main.judgement),
  movingOriginal: xml(moving.originalText),
  movingExplanation: xml(moving.explanation),
  changedJudgement: xml(changed.judgement),
  time: xml(example.time),
  numbers: xml(example.numbers.join(' / ')),
}
writeFileSync(join(out, 'index.html'), template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!(key in values)) throw new Error(`Missing template value: ${key}`)
  return values[key]
}))
writeFileSync(join(out, 'manifest-v3.json'), JSON.stringify({ revision: 3, purpose: { collection: '完整卦例记录，不是图片下载', download: '另行组织的分享卡内容' }, ...example, completeReadingSections: sections.map((s) => s.title), images: sharing.map(({ id, name }) => ({ file: `${id}.png`, name, width: 1080, height: 1440 })) }, null, 2))
console.log(JSON.stringify({ revision: 3, folder: out, completeSections: sections.length, images: sharing.length }))
