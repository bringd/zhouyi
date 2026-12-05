import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const dir = path.dirname(fileURLToPath(import.meta.url))
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless','--disable-gpu','--no-sandbox','--no-first-run','--remote-debugging-port=19333', `--user-data-dir=${path.join(dir,'.chrome-profile-cdp')}`, 'about:blank'], {stdio:'ignore'})
let ws
try {
 let tabs
 for(let i=0;i<60;i++) { try {tabs=await (await fetch('http://127.0.0.1:19333/json')).json(); if(tabs.some(t=>t.type==='page'))break} catch {} await new Promise(r=>setTimeout(r,200)) }
 const tab=tabs.find(t=>t.type==='page')
 ws=new WebSocket(tab.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
 let id=0;const pending=new Map()
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result)}}
 const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}))})
 const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value
 await send('Page.enable')
 const issues=[]
 for(const width of [375,390,768,1440]) {
  await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<600})
  for(const theme of ['a','b','c']) for(const screen of ['home','cast','result']) {
   await send('Page.navigate',{url:`file:///${dir.replaceAll('\\','/')}/index.html?theme=${theme}&screen=${screen}&capture=1`})
   await new Promise(r=>setTimeout(r,180))
   await evaluate('document.fonts.ready.then(()=>true)')
   const layout=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth,visible:document.querySelector(".screen:not([hidden])").id})')
   if(layout.scroll>width||layout.visible!==screen)issues.push({width,theme,screen,...layout})
   if(width===390||width===1440){const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(path.join(dir,`${width===390?'mobile':'desktop'}-${theme}-${screen}.png`),Buffer.from(image.data,'base64'))}
  }
 }
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:true})
 await send('Page.navigate',{url:`file:///${dir.replaceAll('\\','/')}/index.html?theme=a&screen=cast`})
 await new Promise(r=>setTimeout(r,200))
 const interaction=await evaluate(`(()=>{document.querySelector('[data-question]').click();document.querySelectorAll('[data-random]').forEach(b=>b.click());const valid=document.querySelector('form').checkValidity();const question=document.querySelector('textarea').value;document.querySelector('form').requestSubmit();const result=document.querySelector('.screen:not([hidden])').id;document.querySelector('[data-theme="c"]').click();return {valid,question,result,theme:document.querySelector('.preview').dataset.theme,status:document.querySelector('#form-status').textContent}})()`)
 const report={issues,interaction,checked:'36 layouts: 375/390/768/1440 × 3 directions × 3 screens; 18 screenshots',note:'Static mockups only. No production integration or backend requests.'}
 await writeFile(path.join(dir,'checks.json'),JSON.stringify(report,null,2))
 console.log(JSON.stringify(report,null,2))
 await send('Browser.close').catch(()=>{})
} finally {ws?.close();chrome.kill()}
