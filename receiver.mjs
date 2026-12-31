import net from 'node:net'
import http from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {blank, inputs, modes, transport, playable, cap} from './docs/model.mjs'
const has=(obj,key)=>typeof key==='string' && Object.hasOwn(obj,key)
export const decode = s => Number(s.slice(0,2))+(s[2]==='5'?0.5:0)
export const encode = v => String(Math.floor(v)).padStart(2,'0')+(v%1?'5':'')
const isSource=s=>has(inputs,s)||['USB','IPD','SPOTIFY','HDRADIO'].includes(s)
export function parse(line, zones) {
  const z = line.startsWith('Z2')?1:line.startsWith('Z3')?2:0
  const room=zones[z], s=z?line.slice(2):line
  let m
  if ((m=s.match(z?/^(ON|OFF)$/:/^ZM(ON|OFF)$/))) room.power=m[1]==='ON'
  else if (s==='PWSTANDBY') zones.forEach(zone=>zone.power=false)
  else if ((m=s.match(z?/^(\d\d5?)$/:/^MV(\d\d5?)$/))) room.volume=decode(m[1])
  else if ((m=s.match(/^MU(ON|OFF)$/))) room.mute=m[1]==='ON'
  else if ((m=s.match(/^SLP(OFF|\d{3})$/))) room.sleep=Number(m[1])||0
  else if (z && isSource(s)) room.input=s
  else if (!z && (m=s.match(/^SI([A-Z0-9 /+-]+)$/))) room.input=m[1]
  else if (!z && (m=s.match(/^MS(?!QUICK)([A-Z0-9 .+:\/-]+)$/))) room.mode=m[1]
  else if (z && (m=s.match(/^CS(ST|MONO)$/))) room.mode=m[1]
  else if ((m=s.match(/^CV([A-Z0-9]{1,4}) (\d\d5?)$/))) {
    const n=decode(m[2])
    if(n>=38&&n<=62) room.levels[m[1]]=n-50
    else if(!n) delete room.levels[m[1]]
  } else return false
  return true
}
export function command({zone:z,action,value,channel},zones) {
  if(![0,1,2].includes(z)) throw Error('Выберите зону')
  const room=zones[z], p=z?'Z'+(z+1):''
  if(action==='power' && typeof value==='boolean') return [(p||'ZM')+(value?'ON':'OFF'),(p||'ZM')+'?']
  if(!room.power) throw Error('Сначала включите зону')
  if(action==='volume' && Number.isFinite(value) && value>=0 && value*2%1===0 && (value<=cap || value<room.volume) && value<=98 && room.volume!==null) {
    if(value-room.volume>10) throw Error('За один раз можно прибавить не более 10 дБ')
    return [(p||'MV')+encode(value),(p||'MV')+'?']
  }
  if(action==='mute' && typeof value==='boolean') return [p+'MU'+(value?'ON':'OFF'),p+'MU?']
  if(action==='input' && has(inputs,value) && value!=='AIRPLAY' && (z||value!=='SOURCE')) return [(p||'SI')+value,(p||'SI')+'?']
  if(z && action==='mode' && ['ST','MONO'].includes(value)) return [p+'CS'+value,p+'CS?']
  if(!z && action==='mode' && has(modes,value)) return ['MS'+value,'MS?']
  if(action==='sleep' && Number.isInteger(value) && value>=0 && value<=120) return [p+'SLP'+(value?String(value).padStart(3,'0'):'OFF'),p+'SLP?']
  if(action==='level' && has(room.levels,channel) && /^[A-Z0-9]{1,4}$/.test(channel) && Number.isFinite(value) && value*2%1===0 && Math.abs(value)<=12 && Math.abs(value-room.levels[channel])<=1) return [p+'CV'+channel+' '+encode(value+50),p+'CV?']
  if(action==='media' && has(transport,value) && playable.includes(room.input)) return [transport[value]]
  throw Error('Недоступная команда для этой зоны')
}
const queries=['ZM?','MV?','MU?','SI?','MS?','SLP?','CV?','Z2?','Z2MU?','Z2SLP?','Z3?','Z3MU?','Z3SLP?','Z2CS?','Z2CV?','Z3CS?','Z3CV?']
const message='Нет ответа от Denon. Проверьте Wi-Fi и настройку «IP Контроль».'
const unavailable='Mac не видит ресивер. Проверьте доступ к локальной сети и адрес Denon.'
export class Receiver {
  constructor(ip,port=23) {
    this.ip=ip
    this.port=port
    this.zones=blank()
    this.queue=Promise.resolve()
    this.active=0
    this.next=0
    this.last=0
    this.deadline=0
    this.error=''
    this.track=null
    this.timer=setInterval(()=>this.tick(),1000)
    this.timer.unref()
  }
  get online(){ return Boolean(this.sock && this.zones[0].power!==null && this.last>Date.now()-24000) }
  state(){
    this.active=Date.now()
    this.tick()
    return {ip:this.ip,multiMedia:true,online:this.online,error:this.error,zones:this.online?this.zones:blank(),track:this.online?this.track:null}
  }
  close(){
    clearInterval(this.timer)
    this.drop()
  }
  drop(err=''){
    this.sock?.destroy()
    this.sock=null
    this.zones=blank()
    this.track=null
    this.error=err
    this.next=Date.now()+3500
  }
  tick(){
    if(!this.ip){this.error='Укажите IP-адрес Denon в настройках пульта на компьютере.';return}
    const now=Date.now()
    if(now-this.active>45000){ if(this.sock) this.drop();return }
    if(!this.sock){
      if(now>=this.next) this.connect()
      return
    }
    if(now>this.deadline) return this.drop(message)
    if(!this.online) return
    if(now-this.poll>=12000) {
      this.poll=now
      this.send(queries).catch(()=>{})
    }
    const a=this.zones.find(r=>r.power&&playable.includes(r.input))
    if(a&&this.port===23){
      if(!this.metaAt || now-this.metaAt>=5000) {
        this.metaAt=now
        const conn=this.sock, input=a.input
        getTrack(this.ip).then(t=>{if(conn===this.sock && a.input===input) this.track=t})
      }
    } else this.track=null
  }
  connect(){
    this.error=''
    this.deadline=Date.now()+4700
    const s=this.sock=net.createConnection({host:this.ip,port:this.port,family:4})
    s.setNoDelay(true)
    let buffer='',levels=null
    s.on('connect',()=>{
      if(s!==this.sock) return
      this.poll=Date.now()
      this.send(queries).catch(()=>{})
    })
    s.on('data',data=>{
      if(s!==this.sock) return
      buffer+=data.toString('ascii')
      if(buffer.length>65536) return this.drop(message)
      const lines=buffer.split(/[\r\n]/)
      buffer=lines.pop()
      for(const l of lines){
        const line=l.trim()
        if(line==='CVEND'){
          if(levels) this.zones[0].levels=levels
          levels=null
        }
        if(parse(line,this.zones)){
          if(line.startsWith('CV')) {
            if(!levels) levels={}
            const k=line.slice(2).split(' ')[0]
            if(Object.hasOwn(this.zones[0].levels,k)) levels[k]=this.zones[0].levels[k]
          }
          this.last=Date.now()
          if(this.zones[0].power!==null) this.deadline=this.last+23500
        }
      }
    })
    s.on('error',err=>{
      if(s===this.sock) this.drop(['EHOSTUNREACH','EACCES','EPERM'].includes(err.code)?unavailable:message)
    })
    s.on('close',()=>{if(s===this.sock) this.drop(message)})
  }
  send(list) {
    const s=this.sock
    const op=async()=>{
      for(const cmd of list){
        if(!s||s!==this.sock||s.destroyed) throw Error(message)
        s.write(cmd+'\r')
        await delay(/^(?:ZM|Z[23])ON$/.test(cmd)?1050:75)
      }
    }
    return this.queue=this.queue.then(op,op)
  }
  async run(request){
    this.active=Date.now()
    if(!this.online) throw Error('Нет подключения к Denon')
    if(this.busy) throw Error('Дождитесь ответа Denon')
    const commands=command(request,this.zones)
    const s=this.sock
    this.busy=true
    try {
      await this.send(commands)
      if(['power','input','mode'].includes(request.action)){
        this.poll=0
        this.track=null
        this.metaAt=0
      }
      if(request.action!=='media') await delay(110)
      if(!this.online || s!==this.sock) throw Error(message)
      const {zone,action,value,channel}=request, room=this.zones[zone]
      const actual=action==='level'?room.levels[channel]:room[action]
      if(['power','volume','mute','level','sleep'].includes(action) && actual!==value) throw Error('Denon не подтвердил изменение. Проверьте значение на ресивере.')
      return this.state()
    } finally { this.busy=false }
  }
}

function getTrack(ip) {
  return new Promise(resolve=>{
    const req=http.get({host:ip,port:80,path:'/goform/formNetAudio_StatusXml.xml',agent:false},res=>{
      let xml=''
      res.setEncoding('utf8')
      res.on('data',s=>{xml+=s;if(xml.length>64000)req.destroy()})
      res.on('error',()=>resolve(null))
      res.on('end',()=>{
        const field=xml.match(/<szLine[^>]*>([\s\S]*?)<\/szLine>/i)?.[1]||''
        const lines=Array.from(field.matchAll(/<value[^>]*>([^<]*)<\/value>/gi),m=>m[1].trim().replace(/&amp;/g,'&').replace(/&quot;/g,'"').slice(0,200))
        const secondLine=/^airplay$/i.test(lines[1]||'')
        const src=/airplay/i.test(lines[0])||secondLine?'AirPlay':''
        const title=lines[secondLine?2:1]||'',artist=lines[secondLine?3:2]||''
        resolve(title||src?{title,artist,src}:null)
      })
    })
    req.setTimeout(1800,()=>req.destroy())
    req.on('error',()=>resolve(null))
    req.on('close',()=>resolve(null))
  })
}
