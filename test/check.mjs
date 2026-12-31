import {command,parse,decode,encode,Receiver} from '../receiver.mjs'
import {blank} from '../docs/model.mjs'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const z=blank()
for(let i=0;i<=98;i+=.5)assert.equal(decode(encode(i)),i)
for(const l of ['ZMON','MV60','Z2ON','Z245','Z3OFF','Z3NET','Z2MUON','Z2SLP055','Z2CSST','Z2CVFL 505','MSDOLBY SURROUND','MV000'])parse(l,z)
assert.equal(z[0].volume,60)
assert.equal(z[1].volume,45)
assert.equal(z[1].levels.FL,.5)
assert.equal(z[1].mode,'ST')
assert.equal(z[1].sleep,55)
assert.equal(z[2].power,false)
assert.equal(z[2].input,'NET')
for(const [zone,action,value] of [[0,'volume',90],[1,'volume',58],[0,'volume',40.25],[0,'input','TV\rMUON'],[1,'input','__proto__'],[2,'volume',30],[1,'mode','AUTO'],[2,'power','ON'],[0,'sleep',121],[0,'volume',null]]){
 assert.throws(()=>command({zone,action,value},z))
}
assert.equal(command({zone:1,action:'volume',value:45.5},z)[0],'Z2455')
assert.equal(command({zone:0,action:'volume',value:60.5},z)[0],'MV605')
assert.equal(command({zone:1,action:'level',channel:'FL',value:1},z)[0],'Z2CVFL 51')
console.log('PASS volume scale, bounds, parsing, command validation')
const rx=[],times=[]
const tel=net.createServer(c=>{
 let b=''
 const resp={'ZM?':'ZMON','MV?':'MV475\rMVMAX 90','MU?':'MUOFF','SI?':'SINET','SLP?':'SLPOFF','MS?':'MSSTEREO','Z2?':'Z2ON\rZ2NET\rZ245','Z2MU?':'Z2MUOFF','Z2CS?':'Z2CSST','Z2SLP?':'Z2SLPOFF','Z2CV?':'Z2CVFL 50\rZ2CVFR 50','Z3?':'Z3OFF\rZ351','Z3MU?':'Z3MUOFF','Z3CS?':'Z3CSST','Z3CV?':'Z3CVFL 50\rZ3CVFR 50','Z3SLP?':'Z3SLPOFF','CV?':'CVFL 50\rCVFR 50\rCVEND'}
 c.on('data',d=>{
  b+=d.toString()
  const lines=b.split('\r')
  b=lines.pop()
  for (const l of lines){
   times.push(Date.now())
   rx.push(l)
   if(l==='Z2455')resp['Z2?']='Z2ON\rZ2455\rZ2NET'
   if(l==='MV48')resp['MV?']='MV48'
   if(l==='MUON')resp['MU?']=l
   if(l==='Z2SLP030')resp['Z2SLP?']=l
   if(l==='Z2CVFL 505')resp['Z2CV?']=l+'\rZ2CVFR 50'
   if(l==='Z3ON')resp['Z3?']='Z3ON\rZ351'
   if(l==='SITV')resp['SI?']=l
   if(l==='MSDIRECT')resp['MS?']=l
   const response=resp[l]||l
   c.write(response.slice(0,1))
   setTimeout(()=>c.write(response.slice(1)+'\r'),8)
  }
 })
 c.on('error',()=>{})
})
await new Promise(ok=>tel.listen(0,'127.0.0.1',ok))
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'5314',LOCAL_ONLY:'1',MOCK_PORT:String(tel.address().port)}})
const base='http://127.0.0.1:5314/api/'
const post=async data=>{
 const a=await fetch(base+'action',{method:'POST',headers:{'Content-Type':'application/json','X-Remote':'1'},body:JSON.stringify(data)})
 const res=await a.json()
 assert.equal(a.status,200,res.error)
 return res.zones[data.zone]
}
try{
 await new Promise(ok=>child.stdout.once('data',ok))
 await fetch(base+'state')
 await delay(1550)
 assert(rx.every(l=>l.endsWith('?')))
 const a=await (await fetch(base+'state')).json()
 assert(a.online)
 assert.equal(a.zones[1].levels.FR,0)
 assert.equal((await post({action:'volume',zone:1,value:45.5})).volume,45.5)
 assert.equal((await post({action:'volume',zone:0,value:48})).volume,48)
 assert.equal((await post({action:'mute',zone:0,value:true})).mute,true)
 assert.equal((await post({action:'level',zone:1,channel:'FL',value:.5})).levels.FL,.5)
 assert.equal((await post({action:'sleep',zone:1,value:30})).sleep,30)
 await post({action:'media',zone:1,value:'pause'})
 assert.equal((await post({action:'power',zone:2,value:true})).power,true)
 assert.equal((await post({action:'input',zone:0,value:'TV'})).input,'TV')
 assert.equal((await post({action:'mode',zone:0,value:'DIRECT'})).mode,'DIRECT')
 const gaps=times.slice(1).map((t,i)=>t-times[i])
 assert(Math.min(...gaps)>49)
 assert(gaps[rx.indexOf('Z3ON')]>=1000)
 console.log('PASS local HTTP → simulated Denon, all zones, commands and timing',rx.filter(l=>!l.endsWith('?')))
}finally{child.kill();tel.close()}
