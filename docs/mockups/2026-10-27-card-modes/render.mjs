import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'file:///C:/Users/%E9%BD%90/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp/dist/index.mjs'

const out = dirname(fileURLToPath(import.meta.url))
const root = resolve(out, '../../..')
const data = JSON.parse(readFileSync(join(root, 'src/data/hexagrams.json'), 'utf8'))
const main = data.find((h) => h.id === 53)
const changed = data.find((h) => h.id === 20)
const moving = main.yaoLines[2]
const numbers = [103, 101, 603]
if (main.lowerTrigramId !== numbers[0] % 8 || main.upperTrigramId !== numbers[1] % 8 || numbers[2] % 6 !== 3 || changed.binaryCode !== main.binaryCode.slice(0, 2) + '0' + main.binaryCode.slice(3)) throw new Error('Example context mismatch')
const reading = readFileSync(join(out, '../2026-10-27-card-designs/sample-reading.md'), 'utf8')
const sections = reading.split(/^##\s+/m).slice(1).map((block) => {
  const newline = block.indexOf('\n')
  return { title: block.slice(0, newline).trim(), body: block.slice(newline + 1).trim().replace(/\*\*(.+?)\*\*/g, '$1') }
})
const center = 'text-anchor="middle"'
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function t(value, x, y, size, color, extra = '') { return `<text x="${x}" y="${y}" font-family="STSong, SimSun, serif" font-size="${size}" fill="${color}" ${extra}>${xml(value)}</text>` }
function u(value, x, y, size, color, extra = '') { return `<text x="${x}" y="${y}" font-family="Microsoft YaHei, PingFang SC, sans-serif" font-size="${size}" fill="${color}" ${extra}>${xml(value)}</text>` }
function wrap(value, width = 24) {
  const lines = []; let line = '', units = 0
  for (const ch of value) {
    if (ch === '\n') { if (line) lines.push(line); line = ''; units = 0; continue }
    const next = /[\u0000-\u00ff]/u.test(ch) ? 0.55 : 1
    if (units + next > width && line && !/[，。！？；：、）】》”’]/u.test(ch)) { lines.push(line); line = ''; units = 0 }
    line += ch; units += next
  }
  if (line) lines.push(line)
  return lines
}
function para(value, x, y, color = '#30453a', size = 38, step = 62, width = 23) { return wrap(value, width).map((line, i) => t(line, x, y + i * step, size, color)).join('') }
function rule(y, color = '#b9b4a5') { return `<path d="M72 ${y}h936" stroke="${color}" fill="none"/>` }
function svg(body, height = 1440, width = 1080) { return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>` }
function glyph(hex, cx, top, width = 216, step = 39, thickness = 19, marked = true, ink = '#30453a', accent = '#a33a2e') {
  const gap = width * .145
  return [...hex.binaryCode].reverse().map((bit, i) => {
    const position = 6 - i, y = top + i * step, active = marked && position === 3, fill = active ? accent : ink
    const bars = bit === '1' ? `<rect x="${cx - width / 2}" y="${y}" width="${width}" height="${thickness}" fill="${fill}"/>` : `<rect x="${cx - width / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${fill}"/><rect x="${cx + gap / 2}" y="${y}" width="${(width - gap) / 2}" height="${thickness}" fill="${fill}"/>`
    return `<g data-hexagram="${hex.id}" data-position="${position}" data-type="${bit === '1' ? 'yang' : 'yin'}">${bars}${active ? `<circle cx="${cx + width / 2 + 22}" cy="${y + thickness / 2}" r="6" fill="${accent}"/>` : ''}</g>`
  }).join('')
}
function arrow(x, y, color = '#a33a2e') { return `<path d="M${x - 26} ${y}h52m-14-12 14 12-14 12" fill="none" stroke="${color}" stroke-width="3"/>` }
const bg = '#f7f3e9', ink = '#30453a', muted = '#657267', red = '#a33a2e'
const footer = (note = '趣味转述 · 示例卦例') => `${rule(1346)}${u('易 象 阁', 72, 1393, 28, ink, 'letter-spacing="4"')}${u(note, 1008, 1393, 26, muted, 'text-anchor="end"')}`
const shareVariants = [
  { id: 'banter', number: '01', name: '卦象小剧场', tag: '轻吐槽，容易接梗', description: '把所问与卦意写成一来一回的对话，最后留一个能接话的问题。', body: `
    <rect width="1080" height="1440" fill="#edf0dc"/>
    ${u('一 卦 小 剧 场', 72, 104, 30, ink, 'letter-spacing="4"')}${u('关于换工作的一卦', 1008, 104, 28, muted, 'text-anchor="end"')}
    <rect x="62" y="191" width="841" height="153" rx="22" fill="#fffdf4"/>
    <path d="M117 344l-17 24 60-24" fill="#fffdf4"/>
    ${t('我：想立刻换赛道。', 104, 295, 74, ink)}
    <rect x="164" y="377" width="854" height="153" rx="22" fill="#30453a"/>
    <path d="M940 530l26 23-4-23" fill="#30453a"/>
    ${t('卦：先踩稳，再起飞。', 202, 482, 72, '#fffdf4')}
    ${glyph(main, 300, 630, 218, 39, 20)}${glyph(changed, 780, 630, 218, 39, 20)}${arrow(540, 736)}
    ${t('风山渐', 300, 921, 49, ink, center)}${t('风地观', 780, 921, 49, ink, center)}
    ${u('本卦', 300, 590, 28, muted, center)}${u('变卦', 780, 590, 28, muted, center)}
    ${u('九三动 · 从渐进到观察', 540, 986, 30, muted, center)}
    <path d="M72 1040h936" stroke="#a7b59e"/>
    ${u('换你来读——', 72, 1112, 30, muted)}
    ${t('你会劝我稳住，', 72, 1201, 69, ink)}${t('还是边走边试？', 72, 1287, 69, ink)}
    ${footer()}` },
  { id: 'debate', number: '02', name: '你来解这一卦', tag: '让人想留下自己的读法', description: '简短公开情境＋本动变卦，给出两种读法，邀请评论补充依据。', body: `
    <rect width="1080" height="1440" fill="#faf2e5"/><rect width="18" height="1440" fill="${red}"/>
    ${u('一 卦 多 解 / 053', 72, 100, 30, red, 'letter-spacing="3"')}${u('易象阁', 1008, 100, 28, ink, 'text-anchor="end"')}
    ${t('先等等，', 72, 249, 108, ink)}${t('还是去试试？', 72, 380, 108, ink)}
    ${u('关于换工作的一卦 · 九三动', 72, 450, 30, muted)}
    <rect x="72" y="503" width="936" height="362" fill="none" stroke="#cabca5"/>
    ${glyph(main, 298, 554, 214, 37, 18)}${glyph(changed, 782, 554, 214, 37, 18)}${arrow(540, 656)}
    ${t('风山渐', 298, 822, 48, ink, center)}${t('风地观', 782, 822, 48, ink, center)}
    ${u('你读到的是哪一种？', 72, 934, 32, muted)}
    <rect x="72" y="970" width="448" height="150" rx="4" fill="#fff9ed" stroke="${red}" stroke-width="2"/>
    <rect x="560" y="970" width="448" height="150" rx="4" fill="#fff9ed" stroke="${red}" stroke-width="2"/>
    ${u('A', 112, 1067, 48, red)}${t('再等等', 330, 1068, 58, red, center)}
    ${u('B', 600, 1067, 48, red)}${t('去试试', 818, 1068, 58, red, center)}
    ${t('也欢迎第三种解法。', 72, 1214, 59, ink)}
    ${u('评论写 A / B，或说说你的依据。', 72, 1286, 34, muted)}
    ${footer('一卦多解 · 选项不是标准答案')}` },
  { id: 'resonance', number: '03', name: '慢慢来也算数', tag: '画面共鸣，适合转给朋友', description: '把“渐”的意味画成一段小路，落回每个人都经历过的等待。', body: `
    <rect width="1080" height="1440" fill="#f4edda"/>
    ${u('把 卦 意 画 成 一 句 话', 72, 102, 29, muted, 'letter-spacing="3"')}
    ${t('我想一步到位，', 72, 242, 92, ink)}${t('这一卦叫「渐」。', 72, 355, 92, ink)}
    <path d="M44 816Q188 630 383 708T716 586Q870 460 1036 536V890H44Z" fill="#d2d8b6"/>
    <path d="M44 875Q276 758 487 808T1036 691V903H44Z" fill="#b6c5a3"/>
    <path d="M104 847Q322 847 322 759T540 679Q701 676 784 561" fill="none" stroke="#6c7f60" stroke-width="4" stroke-dasharray="10 13"/>
    <circle cx="104" cy="847" r="12" fill="${red}"/><circle cx="540" cy="679" r="10" fill="#fff9ec" stroke="#6c7f60" stroke-width="3"/>
    <path d="M784 562v-89m0 47q-57-3-60-54 55-7 60 54m0-16q49-4 55-43-45-5-55 43" fill="#5f7c58" stroke="#5f7c58" stroke-width="3"/>
    ${t('渐', 916, 784, 154, '#6c8261', 'text-anchor="middle"')}
    ${u('进度慢一点，也没有掉线。', 72, 475, 36, muted)}
    ${glyph(main, 149, 962, 108, 17, 9)}${t('风山渐', 242, 1020, 43, ink)}
    ${glyph(changed, 682, 962, 108, 17, 9)}${t('风地观', 775, 1020, 43, ink)}
    ${arrow(540, 1007)}${u('九三动', 540, 1063, 27, muted, center)}
    ${t('你最近，也在等一件事', 72, 1164, 58, ink)}${t('慢慢变好吗？', 72, 1247, 72, ink)}
    ${u('聊聊你的那件事。', 72, 1310, 33, muted)}
    ${footer('卦意插画 · 示例卦例')}` },
]
for (const variant of shareVariants) {
  const content = svg(variant.body)
  writeFileSync(join(out, `share-${variant.id}.svg`), content)
  await sharp(Buffer.from(content)).png().toFile(join(out, `share-${variant.id}.png`))
}

const archive = []
archive.push(u('易 象 阁 / 完 整 卦 例', 72, 104, 32, ink, 'letter-spacing="3"'), u('私人留存 · 示例', 1008, 104, 28, muted, 'text-anchor="end"'))
archive.push(rule(146), t('这一卦，留给以后的自己。', 72, 252, 68, ink), u('三数起卦  ·  2026.10.27 08:30  ·  103 / 101 / 603', 72, 318, 29, muted))
archive.push(u('所 问 之 事', 72, 401, 28, muted), t('想调整工作方向，怎样把握节奏？', 72, 465, 43, ink))
archive.push(`<rect x="72" y="520" width="936" height="362" fill="none" stroke="#b9b4a5"/>`, u('本卦 / 053', 298, 572, 27, muted, center), u('变卦 / 020', 782, 572, 27, muted, center), glyph(main, 298, 613, 214, 34, 17), glyph(changed, 782, 613, 214, 34, 17), arrow(540, 700), t(main.name, 298, 852, 46, ink, center), t(changed.name, 782, 852, 46, ink, center))
let y = 965
const block = (title, value, description) => {
  archive.push(t(title, 72, y, 45, ink)); y += 72
  archive.push(para(value, 72, y)); y += wrap(value, 23).length * 62 + 27
  if (description) { archive.push(para(description, 72, y, muted, 36, 58, 25)); y += wrap(description, 25).length * 58 + 25 }
  archive.push(rule(y)); y += 83
}
block('本卦卦辞 · 风山渐', main.judgement)
block('动爻 · 九三', moving.originalText, moving.explanation)
block('变卦卦辞 · 风地观', changed.judgement)
archive.push(u('卦 象 完 整 解 读 / AI 参 考', 72, y, 29, red, 'letter-spacing="3"')); y += 90
for (const section of sections) block(section.title, section.body)
archive.push(u('易学文化研究与自我反思 · 非现实决策的唯一依据', 72, y, 29, muted)); y += 75
const archiveSvg = svg(`<rect width="1080" height="${y}" fill="${bg}"/>${archive.join('')}`, y)
writeFileSync(join(out, 'archive-full.svg'), archiveSvg)
await sharp(Buffer.from(archiveSvg)).png().toFile(join(out, 'archive-full.png'))
await sharp(join(out, 'archive-full.png')).extract({ left: 0, top: 0, width: 1080, height: 920 }).png().toFile(join(out, 'archive-cover.png'))

const montageBody = svg(shareVariants.map((s, i) => u(`${s.number} · ${s.name}`, 110 + i * 1110, 100, 43, ink)).join(''), 1580, 3440)
await sharp({ create: { width: 3440, height: 1580, channels: 4, background: '#e9e9df' } }).composite([
  ...await Promise.all(shareVariants.map(async (s, i) => ({ input: await sharp(join(out, `share-${s.id}.png`)).resize(1000, 1333).toBuffer(), left: 110 + i * 1110, top: 160 }))),
  { input: Buffer.from(montageBody), left: 0, top: 0 },
]).png().toFile(join(out, 'sharing-comparison.png'))

const articles = shareVariants.map((s) => `<article><header><span>${s.number}</span><div><h3>${s.name}</h3><p>${s.description}</p></div></header><a class="artwork" href="share-${s.id}.png" target="_blank" aria-label="放大${s.name}"><img src="share-${s.id}.png" width="1080" height="1440" alt="${s.name}趣味分享卡"/></a><div class="downloads"><a href="share-${s.id}.png" download="易象阁-${s.name}-示例.png">下载这版分享卡</a><span>${s.tag}</span></div></article>`).join('')
writeFileSync(join(out, 'index-round2.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>易象阁 · 完整留存与趣味分享</title><style>*{box-sizing:border-box}body{margin:0;background:#e9e9df;color:#30453a;font:15px/1.7 "Microsoft YaHei",sans-serif}main{max-width:1440px;margin:auto;padding:38px 28px 64px}.eyebrow{font-size:12px;letter-spacing:3px}h1{font:36px/1.5 SimSun,serif;margin:12px 0}p{margin:0;color:#637065}nav{display:flex;gap:12px;margin:26px 0 20px}button,.downloads a,.archive-actions a{font:14px "Microsoft YaHei",sans-serif;min-height:44px;padding:11px 18px;border:1px solid #a3ad9e;background:transparent;color:inherit;text-decoration:none;border-radius:4px;cursor:pointer}button[aria-pressed=true],.downloads a,.archive-actions a:first-child{background:#304c3f;color:#fff;border-color:#304c3f}.notice{padding:15px 20px;background:#f7f7ef;border:1px solid #bcc4b3;margin:0 0 20px}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:27px}article header{display:flex;gap:12px;min-height:124px;padding:14px 0}article header>span{font:28px/1.4 Georgia,serif;color:#a33a2e}h2,h3{font-family:SimSun,serif;font-weight:400}h3{font-size:24px;line-height:1.4;margin:0 0 9px}article header p{font-size:13px}.artwork{display:block;box-shadow:0 10px 27px #243e2b18}img{display:block;width:100%;height:auto}.downloads{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px}.downloads span{font-size:12px;color:#637065}.archive-layout{display:grid;grid-template-columns:minmax(280px,440px) 1fr;gap:48px;align-items:start;padding-top:22px}.archive-cover{background:#fff;box-shadow:0 10px 27px #243e2b18}.archive-cover small{display:block;padding:12px 18px;color:#637065}.archive-info{padding:20px 0}h2{font-size:30px;margin:0 0 14px}.archive-info ol{padding-left:24px;line-height:2.2;margin:22px 0}.archive-info li::marker{color:#a33a2e}.archive-actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}.footnote{margin-top:38px;padding-top:20px;border-top:1px solid #b9c2b1;font-size:13px}[hidden]{display:none!important}a{color:inherit}:focus-visible{outline:3px solid #a33a2e;outline-offset:4px}@media(max-width:920px){.cards{grid-template-columns:1fr;max-width:520px;margin:auto}.archive-layout{grid-template-columns:1fr;max-width:600px;gap:20px}main{padding:28px 18px}h1{font-size:29px}article header{min-height:96px}.archive-cover{max-width:440px}}</style><main><div class="eyebrow">ORIX STUDIO / CARD MODES / 2026.10.27</div><h1>一份留给自己，一张发给朋友。</h1><p>完整留存把这次解读保存下来；趣味分享用一个梗、一种读法或一点共鸣，邀请朋友接话。</p><nav aria-label="导出用途"><button type="button" data-mode="sharing" aria-pressed="true">趣味分享 · 三个方向</button><button type="button" data-mode="archive" aria-pressed="false">完整留存 · 长图结构</button></nav><section id="sharing-panel"><div class="notice">同一示例：风山渐 · 九三动 → 风地观。分享卡采用简短公开情境，不带完整原问题、三数和私人备注；文案为可调整的趣味转述。</div><div class="cards">${articles}</div></section><section id="archive-panel" hidden><div class="archive-layout"><div class="archive-cover"><a href="archive-full.png" target="_blank" aria-label="查看完整留存长图"><img src="archive-cover.png" width="1080" height="920" alt="完整留存版封面及卦象结构预览"/></a><small>这里显示封面；点击查看或下载完整长图。</small></div><div class="archive-info"><h2>保存的是完整内容。</h2><p>专门为留存重新排版，正文按实际内容延长。卦象、动爻和六节解读都放在同一张图里，不以一段摘要替代全文。</p><ol><li>所问之事、起卦时间和原始三数</li><li>本卦、动爻、变卦的清晰对照</li><li>本卦卦辞、动爻原文及释义、变卦卦辞</li><li>全部六节解读：概要、状态、变化、趋势、行动、风险</li><li>AI 标识与日期；实际有感言时可在结尾保留</li></ol><div class="archive-actions"><a href="archive-full.png" download="易象阁-完整卦例-示例.png">保存完整解读长图</a><a href="archive-full.png" target="_blank">原尺寸查看</a></div><p style="margin-top:22px;font-size:13px">当前示例为 1080 × ${y}。情境、时间与三数为设计示例，不是用户真实个人记录。</p></div></div></section><p class="footnote">当前是第二轮设计对照稿。原有三版保留；本轮不改变解读生成及页面显示逻辑，也不向任何平台发布内容。</p></main><script>const panels={sharing:document.getElementById('sharing-panel'),archive:document.getElementById('archive-panel')};for(const button of document.querySelectorAll('[data-mode]')){button.addEventListener('click',()=>{for(const other of document.querySelectorAll('[data-mode]'))other.setAttribute('aria-pressed',String(other===button));for(const [key,panel] of Object.entries(panels))panel.hidden=key!==button.dataset.mode})}</script></html>`)
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ mainId: main.id, changedId: changed.id, movingLine: 3, numbers, sections: sections.map((s) => s.title), archive: { width: 1080, height: y }, sharing: shareVariants.map(({ id, name }) => ({ id, name, width: 1080, height: 1440 })) }, null, 2))
console.log(JSON.stringify({ archiveHeight: y, sections: sections.length, sharing: shareVariants.map((s) => s.name), folder: out }))
