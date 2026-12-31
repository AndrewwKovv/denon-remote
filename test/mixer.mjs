import {Receiver,parse,command} from '../receiver.mjs'
import {toVolume,toPercent,maximum,blank} from '../docs/model.mjs'
import {strict as assert} from 'node:assert'
import {setTimeout as delay} from 'node:timers/promises'
import net from 'node:net'

const rooms=blank()
for(const x of ['ZMON','MV42','MVMAX 90','Z2ON','Z240','Z2MAX 70','Z3ON','Z330'])parse(x,rooms)
assert.deepEqual(rooms.map(maximum),[90,70,98])
for(let i=0;i<3;i++){
  const r=rooms[i]
  let prev=0
  for(let n=0;n<=100;n++){
    const v=toVolume(n,r,i)
    assert(v>=prev&&v<=maximum(r))
    assert.equal(toPercent({...r,volume:v,percent:n},i),n)
    prev=v
  }
  assert.equal(toVolume(0,r,i),0)
  assert.equal(toVolume(100,r,i),maximum(r))
}
assert.throws(()=>command({zone:1,action:'volume',value:75,confirmed:true},rooms))
console.log('PASS 0–100%, independent receiver maxima, round trips')

let peer, zone3Power='Z3ON'
const log=[]
const values=['45','35','49']
const reply={'ZM?':'ZMON','MU?':'MUOFF','Z2MU?':'Z2MUOFF','Z3MU?':'Z3MUOFF'}
const tel=net.createServer(c=>{
  peer=c
  let buf=''
  c.on('error',()=>{})
  c.on('data',data=>{
    buf+=data
    const lines=buf.split('\r')
    buf=lines.pop()
    for(const l of lines){
      if(l==='MV?'){c.write('MV'+values[0]+'\rMVMAX 90\r');continue}
      if(l==='Z2?'){c.write('Z2ON\rZ2'+values[1]+'\rZ2MAX 70\r');continue}
      if(l==='Z3ON'||l==='Z3OFF')zone3Power=l
      if(l==='Z3?'){c.write(zone3Power+'\rZ3'+values[2]+'\r');continue}
      if(reply[l])c.write(reply[l]+'\r')
      if(l.endsWith('?'))continue
      log.push(l)
      const m=l.match(/^(MV|Z2|Z3)(\d\d5?)$/)
      if(m)values[['MV','Z2','Z3'].indexOf(m[1])]=m[2]
      if(l.includes('MU'))reply[l.split('MU')[0]+'MU?']=l
      c.write(l+'\r')
    }
  })
})
await new Promise(ok=>tel.listen(0,'127.0.0.1',ok))
const r=new Receiver('127.0.0.1',tel.address().port)
r.link(true)
try{
  r.state()
  await delay(1550)
  assert.equal(log.length,0)
  await assert.rejects(r.run({zone:0,action:'percent',value:100}))
  await assert.rejects(r.run({zone:0,action:'percent',value:101,confirmed:true}))
  await r.run({zone:0,action:'percent',value:100,confirmed:true})
  assert.deepEqual(values,['90','70','98'])
  assert.deepEqual(r.zones.map(toPercent),[100,100,100])
  await r.run({zone:2,action:'percent',value:0})
  assert.deepEqual(values,['00','00','00'])
  await r.run({zone:1,action:'percent',value:50,confirmed:true})
  assert.deepEqual(values,['45','35','49'])
  await r.run({zone:0,action:'mute',value:true})
  assert(r.zones.every(x=>x.mute))
  await delay(Math.max(0,r.suppressUntil-Date.now())+100)
  peer.write('MV36\r')
  values[0]='36'
  await delay(1000)
  assert.deepEqual(values,['36','28','39'])
  assert.deepEqual(r.zones.map(toPercent),[40,40,40])
  const count=log.length
  await delay(400)
  assert.equal(log.length,count)
  // A second turn of the knob can arrive while the other zones are still changing.
  values[0]='315'
  peer.write('MV315\r')
  await delay(380)
  values[0]='27'
  peer.write('MV27\r')
  await delay(1100)
  assert.deepEqual(r.zones.map(toPercent),[30,30,30])
  const afterBurst=log.length
  peer.write('MV855\r')
  values[0]='855'
  await delay(600)
  assert.equal(r.proposal,95)
  assert.equal(log.length,afterBurst)
  await r.run({zone:0,action:'link',value:false})
  await assert.rejects(r.run({zone:2,action:'percent',value:40,linked:true}))
  await r.run({zone:2,action:'percent',value:20})
  assert.deepEqual(values,['855','21','20'])
  await r.run({zone:2,action:'percent',value:30})
  assert.deepEqual(values,['855','21','29'])
  // Power stays independent of group volume. The inactive zone keeps its stored level.
  await r.run({zone:0,action:'link',value:true})
  await r.run({zone:2,action:'power',value:false})
  assert.equal(r.zones[2].power,false)
  const before=log.length
  await r.run({zone:1,action:'percent',value:15})
  assert.deepEqual(values,['135','11','29'])
  assert(!log.slice(before).some(l=>l.startsWith('Z3')))
  assert.equal(r.zones[2].power,false)
  console.log('PASS inactive zone retains volume and power')
  console.log('PASS all three zones, safe start, external changes, no echo, unlink, mute, large rises')
} finally {r.close();tel.close()}
