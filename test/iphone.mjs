import assert from 'node:assert/strict'
import fs from 'node:fs'
import {directReceiver,directRoom} from '../iphone/direct.mjs'
import {build} from '../iphone/build.mjs'
import {toPercent} from '../docs/model.mjs'
const {html,script,pack}=build()
assert.deepEqual(JSON.parse(fs.readFileSync(new URL('../docs/DenonMixer.scriptable',import.meta.url))),pack)
assert.equal(html.split('__LOCAL_SETTINGS__').length,2)
assert.ok(!html.includes('src="./'))
assert.ok(!html.includes('href="./icons'))
const vol=[33,33,33],power=[true,true,true],mute=[false,false,false]
const names=['KINOZAL','BARBEKU','BANYA']
const writes=[]
const settings={ip:'192.168.1.12',linked:false,mainLimit:98}
let gap='once',visible=true
function xml(i){
  return '<item><Zone><value>'+names[i]+' </value></Zone><Power><value>'+(power[i]?'ON':'OFF')+'</value></Power><MasterVolume><value>'+(vol[i]-80)+'</value></MasterVolume><Mute><value>'+(mute[i]?'on':'off')+'</value></Mute><InputFuncSelect><value>AirPlay</value></InputFuncSelect><VolumeDisplay><value>Absolute</value></VolumeDisplay></item>'
}
const io=async msg=>{
 if(msg.save){Object.assign(settings,msg.save);return true}
 if(msg.read!==undefined)return xml(msg.read)
 const cmd=msg.command
 writes.push(cmd)
 let m=cmd.match(/^(MV|Z2|Z3)(\d\d)(5?)$/)
 if(m){
   if(cmd.startsWith('Z2')&&gap==='once'){gap='';return true}
   if(gap==='always')return true
   const i=['MV','Z2','Z3'].indexOf(m[1])
   if(gap==='manual'){vol[i]=20;return true}
   vol[i]=Number(m[2])+(m[3]?0.5:0)
   if(gap==='timeout')throw Error('response lost')
 }else if((m=cmd.match(/^(Z2|Z3)?MU(ON|OFF)$/)))mute[m[1]?Number(m[1][1])-1:0]=m[2]==='ON'
 else if((m=cmd.match(/^(ZM|Z2|Z3)(ON|OFF)$/)))power[['ZM','Z2','Z3'].indexOf(m[1])]=m[2]==='ON'
 return true
}
const api=directReceiver(io,settings,{wait:async()=>{},visible:()=>visible})
const act=(action,value,zone=0,confirmed=false)=>api('action',{action,value,zone,confirmed,linked:settings.linked})
assert.equal(directRoom(xml(0).replace('-47','-28.5'),0).volume,51.5)
assert.equal(directRoom(xml(1).replace('-47','--'),1).volume,0)
assert.throws(()=>directRoom('',0))
assert.deepEqual((await api('state')).zoneNames,names)
assert.equal(writes.length,0)
await act('link',true)
const linked=await act('percent',35)
assert.deepEqual(linked.zones.map(toPercent),[35,35,35])
assert.deepEqual(writes,['MV345','Z234','Z234','Z334'])
writes.length=0
await assert.rejects(act('percent',100),/Подтвердите/)
assert.equal(writes.length,0)
await act('mute',true)
assert.deepEqual(mute,[true,true,true])
await act('power',false,2)
gap='timeout'
writes.length=0
await act('percent',36)
assert.deepEqual(writes,['MV355','Z235'])
assert.equal(vol[2],34)
await act('link',false)
gap='always';writes.length=0
await assert.rejects(act('percent',31,1),/не подтвердил/)
assert.deepEqual(writes,['Z230','Z230','Z230'])
gap='manual';writes.length=0
await assert.rejects(act('percent',31,1),/не подтвердил/)
assert.deepEqual(writes,['Z230'])
assert.equal(vol[1],20)
visible=false
await assert.rejects(act('percent',30,1),/Обновите/)
visible=true
gap='';writes.length=0
await act('media','pause',0)
assert.deepEqual(writes,['NS9B'])
console.log('PASS phone mixer: linking, power, mute, lost command, dropped ACK, manual change, large rise, inactive and hidden controls')
const realClock=Date.now
try{
 let clock=20000
 Date.now=()=>clock
 vol[0]=33;vol[1]=33
 const api2=directReceiver(io,{...settings,linked:true},{wait:async()=>{}})
 await api2('state')
 writes.length=0
 clock+=2400
 vol[1]=34
 await api2('state')
 assert.deepEqual(writes,['MV345'])
 clock+=2400
 await api2('state')
 assert.deepEqual(writes,['MV345'])
 clock+=2100
 vol[1]=70
 assert.equal((await api2('state')).proposal,71)
 assert.deepEqual(writes,['MV345'])
}finally{Date.now=realClock}
console.log('PASS external level follows only while active, no echo or large automatic rise')
// Run the complete packaged Scriptable program with a stub for its native iOS APIs.
const seen=[],events=[{read:0},{read:1},{read:2},{command:'MV345'},{command:'Z2MUON'},{command:'Z3OFF'},{command:'MV99&other'},{save:{ip:'bad',mainLimit:98}}]
let injected,completed=false
class Request {
 constructor(url){this.url=url}
 async loadString(){
   assert.equal(this.onRedirect(),null)
   seen.push(this.url)
   this.response={statusCode:200}
   return this.url.endsWith('Status.xml')?xml(0):''
 }
}
class WebView {
 async loadHTML(s){injected=s}
 present(){return new Promise(()=>{})}
 async evaluateJavaScript(code,callback){
   if(!callback)return
   if(!events.length)return null
   return JSON.stringify({payload:events.shift(),id:events.length})
 }
}
const FileManager={local:()=>({documentsDirectory:()=>'',joinPath:()=>'',fileExists:()=>true,readString:()=>JSON.stringify(settings)})}
await new Function('FileManager','WebView','Request','Script','return (async()=>{'+script+'})()')(FileManager,WebView,Request,{complete(){completed=true}})
assert.ok(completed)
assert.ok(!injected.includes('__LOCAL_SETTINGS__'))
assert.equal(seen.length,6)
assert.ok(seen.every(s=>s.startsWith('http://'+settings.ip+'/goform/')))
assert.ok(seen[0].endsWith('formMainZone_MainZoneXmlStatus.xml'))
assert.ok(seen[1].endsWith('formZone2_Zone2XmlStatus.xml'))
assert.ok(seen[2].endsWith('formZone3_Zone3XmlStatus.xml'))
assert.ok(seen[3].endsWith('formiPhoneAppDirect.xml?MV345'))
console.log('PASS self-contained Scriptable package, local settings, restricted HTTP destinations and native bridge')
