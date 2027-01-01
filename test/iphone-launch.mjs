import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const src=readFileSync(new URL('../docs/iphone.mjs',import.meta.url),'utf8')
const file=readFileSync(new URL('../docs/DenonMixer2.scriptable',import.meta.url))
const page=readFileSync(new URL('../docs/iphone.html',import.meta.url),'utf8')
assert.ok(page.includes('id="connect" href="./DenonMixer2.scriptable" download='))
assert.ok(page.includes('id="run" href="scriptable:///run/DenonMixer2"'))
function storage(){
  const m=new Map()
  return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}
}
async function startup({canShare=true,share,hash='#avr=192.168.10.11&max=85',before,broken=false}={}){
  const sessionStorage=before?.sessionStorage||storage(),localStorage=before?.localStorage||storage()
  const els=new Map()
  const $=s=>{
    if(!els.has(s))els.set(s,{querySelector:child=>$(s+' '+child),setAttribute(){},removeAttribute(){},open:true})
    return els.get(s)
  }
  const browser={share,canShare:()=>canShare}
  runInNewContext(src,{location:{hash},navigator:browser,localStorage,sessionStorage,document:{querySelector:$},URLSearchParams,File,TextDecoder,
    fetch:async()=>({ok:!broken,arrayBuffer:async()=>new Uint8Array(file).buffer})})
  await new Promise(resolve=>setImmediate(resolve))
  return {sessionStorage,localStorage,$,click:async()=>{
    let prevented=false
    await $('#connect').onclick({preventDefault:()=>{prevented=true}})
    return prevented
  }}
}
let transfers=0
const share=async data=>{
  transfers++
  assert.equal(data.files.length,1)
  assert.equal(data.files[0].name,'DenonMixer2.scriptable')
  assert.deepEqual(Buffer.from(await data.files[0].arrayBuffer()),file)
}
const first=await startup({share})
assert.equal(first.$('#run').href,'scriptable:///run/DenonMixer2?avr=192.168.10.11&max=85')
assert.equal(first.$('#connect span').textContent,'Подключить микшер')
assert.equal(await first.click(),true)
assert.equal(transfers,1)
assert.ok(first.$('#run').className.includes('primary'))
assert.ok(!first.localStorage.getItem('denon-prefer-phone'))
const back=await startup({before:first,share})
assert.ok(back.$('#run').className.includes('primary'))
back.$('#run').onclick()
const saved=await startup({before:back,share})
assert.equal(saved.$('#instructions').open,false)
saved.$('#mac').onclick()
assert.equal(saved.localStorage.getItem('denon-prefer-phone'),'mac')
const cancel=await startup({share:async()=>{throw new DOMException('Cancel','AbortError')}})
assert.equal(await cancel.click(),true)
assert.ok(cancel.$('#connect').className.includes('primary'))
assert.ok(!cancel.sessionStorage.getItem('denon-transfer-v2'))
const denied=await startup({share:async()=>{throw Error('type')}})
assert.equal(await denied.click(),true)
assert.equal(await denied.click(),false)
for(const scenario of [{canShare:false,share},{},{broken:true,share}]){
  const fallback=await startup(scenario)
  assert.equal(await fallback.click(),false)
  assert.equal(fallback.sessionStorage.getItem('denon-transfer-v2'),'download')
}
const invalid=await startup({hash:'#avr=8.8.8.8&max=102'})
assert.equal(invalid.$('#run').href,undefined)
assert.equal(transfers,1)
console.log('PASS iPhone launcher: exact file, cancellation, download, explicit launch, remembered preference, local IP')
