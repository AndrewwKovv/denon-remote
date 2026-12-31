import assert from 'node:assert/strict'
import net from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {Receiver,readZoneName} from '../receiver.mjs'

const sample='<rx><cmd><zone1>MAIN ZONE</zone1><zone2>BBQ &amp; Patio</zone2><zone3>Баня</zone3></cmd></rx>'
assert.deepEqual([0,1,2].map(i=>readZoneName(sample,i)),['','BBQ & Patio','Баня'])
assert.equal(readZoneName('<ZoneName><value>Кинотеатр</value></ZoneName>',0),'Кинотеатр')
assert.equal(readZoneName('<ZoneName><value>ZONE 3</value></ZoneName>',2),'')
assert.equal(readZoneName('<item><Zone><value>BANYA </value></Zone><Power><value>OFF</value></Power></item>',2),'BANYA')
const log=[],vol=['32','32','32'],prefix=['MV','Z2','Z3']
let mode='drop'
const avr=net.createServer(c=>{
  let pending=''
  c.on('error',()=>{})
  c.on('data',data=>{
    const lines=(pending+data).split('\r')
    pending=lines.pop()
    for(const l of lines){
      if(l==='ZM?')c.write('ZMON\r')
      if(l==='MV?')c.write('MV'+vol[0]+'\r')
      if(l==='Z2?'||l==='Z3?'){
        const z=l.slice(0,2)
        c.write(z+'ON\r'+z+vol[prefix.indexOf(z)]+'\r')
      }
      if(l.endsWith('?'))continue
      log.push(l)
      const idx=prefix.indexOf(l.slice(0,2))
      if(idx<0)continue
      if(mode==='drop'&&idx===1&&log.filter(x=>x.startsWith('Z2')).length===1)continue
      if(mode==='offline')continue
      if(mode==='manual'){vol[idx]='24';c.write(prefix[idx]+'24\r');continue}
      vol[idx]=l.slice(2)
      if(idx!==2)c.write(l+'\r') // third zone only answers explicit readbacks
    }
  })
})
await new Promise(ok=>avr.listen(0,'127.0.0.1',ok))
const receiver=new Receiver('127.0.0.1',avr.address().port)
try{
  receiver.link(true);receiver.state();await delay(1450)
  await receiver.run({action:'percent',zone:0,value:35})
  assert.deepEqual(log,['MV345','Z234','Z334','Z234'])
  assert.deepEqual(vol,['345','34','34'])
  console.log('PASS dropped write retried only for missing zone, lost acknowledgement checked without duplicate')
  mode='offline'
  receiver.link(false);log.length=0
  await assert.rejects(receiver.run({action:'percent',zone:1,value:31}),/не подтвердил/)
  assert.deepEqual(log,['Z230','Z230','Z230'])
  log.length=0;mode='manual'
  await assert.rejects(receiver.run({action:'percent',zone:1,value:31}),/не подтвердил/)
  assert.deepEqual(log,['Z230'])
  assert.equal(receiver.zones[1].volume,24)
  console.log('PASS bounded retries, manual override wins, receiver zone labels and fallback')
}finally{receiver.close();avr.close()}
