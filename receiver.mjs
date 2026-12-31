import net from 'node:net'
import http from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {blank, inputs, modes, transport, playable, cap, maximum, toVolume, toPercent, activeZones, isLargeRise} from './docs/model.mjs'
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
  else if ((m=s.match(z?/^(?:MV)?MAX *(\d\d5?)$/:/^MVMAX *(\d\d5?)$/))){
    const limit=decode(m[1])
    if(limit>0&&limit<=cap)room.maxVolume=limit
  }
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
export function command({zone:z,action,value,channel,confirmed},zones) {
  if(![0,1,2].includes(z)) throw Error('Выберите зону')
  const room=zones[z], p=z?'Z'+(z+1):''
  if(action==='power' && typeof value==='boolean') return [(p||'ZM')+(value?'ON':'OFF'),(p||'ZM')+'?']
  if(!room.power) throw Error('Сначала включите зону')
  if(action==='volume' && Number.isFinite(value) && value>=0 && value*2%1===0 && value<=maximum(room) && value<=cap && room.volume!==null) {
    if(value-room.volume>10 && confirmed!==true) throw Error('Подтвердите увеличение громкости')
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
    this.linked=false
    this.suppressUntil=0
    this.proposal=null
    this.writeGuard=new Map()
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
    return {ip:this.ip,linked:this.linked,proposal:this.proposal,multiMedia:true,online:this.online,error:this.error,zones:this.online?this.zones:blank(),track:this.online?this.track:null}
  }
  close(){
    clearInterval(this.timer)
    this.drop()
  }
  drop(err=''){
    clearTimeout(this.followTimer)
    this.proposal=null
    this.writeGuard.clear()
    this.externalSource=null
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
    if((!this.linked||!this.active)&&now-this.active>45000){ if(this.sock) this.drop();return }
    if(!this.sock){
      if(now>=this.next) this.connect()
      return
    }
    if(now>this.deadline) return this.drop(message)
    if(!this.online) return
    if(!this.busy&&now-this.poll>=15000) {
      this.poll=now
      this.send(queries).catch(()=>{})
    }
    const a=this.zones.find(r=>r.power&&playable.includes(r.input))
    if(a&&this.port===23&&now-this.active<45000){
      if(!this.metaAt || now-this.metaAt>=5000) {
        this.metaAt=now
        const conn=this.sock, input=a.input
        getTrack(this.ip).then(t=>{if(conn===this.sock && a.input===input) this.track=t})
      }
    } else this.track=null
  }
  connect(){
    this.suppressUntil=Date.now()+5500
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
        const idx=line.startsWith('Z2')?1:line.startsWith('Z3')?2:0
        const current=this.zones[idx]
        const oldVolume=current.volume, oldPower=current.power, oldSource=current.input
        if(parse(line,this.zones)){
          if(oldPower!==current.power||oldSource!==current.input){
            this.suppressUntil=Math.max(this.suppressUntil,Date.now()+2400)
            clearTimeout(this.followTimer)
            this.proposal=null
          }
          if(oldVolume!==null && current.volume!==oldVolume){
            delete current.percent
            const eligible=!this.busy||this.externalSource===idx
            if(current.power&&this.linked&&eligible&&Date.now()>this.suppressUntil&&Date.now()>(this.writeGuard.get(idx)||0))this.follow(idx)
          }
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
  link(value){
    this.linked=value
    this.proposal=null
    clearTimeout(this.followTimer)
  }
  // Respond to a settled change on the physical knob or AirPlay. Never mirror
  // an initial status dump, reconnection, input switch or our own acknowledgements.
  follow(idx){
    clearTimeout(this.followTimer)
    this.followTimer=setTimeout(async()=>{
      if(!this.online||!this.linked||!this.zones[idx].power||Date.now()<this.suppressUntil)return
      if(this.busy){
        if(this.externalSource===idx)this.follow(idx)
        return
      }
      const pct=toPercent(this.zones[idx],idx)
      const others=activeZones(this.zones,idx,true).filter(i=>i!==idx)
      if(!others.length||pct===null)return
      if(isLargeRise(this.zones,others,pct)||pct===100&&others.some(i=>toPercent(this.zones[i],i)!==100)){
        this.proposal=pct
        return
      }
      try{await this.run({zone:idx,action:'percent',value:pct,skip:idx},true)}catch{}
    },320)
  }
  async run(request,external=false){
    this.active=Date.now()
    if(!this.online) throw Error('Нет подключения к Denon')
    if(this.busy) throw Error('Дождитесь ответа Denon')
    const {action,zone,value,channel}=request
    if(![0,1,2].includes(zone))throw Error('Выберите зону')
    if(action==='link' && typeof value==='boolean'){
      this.link(value)
      return this.state()
    }
    const group=action==='percent'||action==='mute'
    const targets=group?activeZones(this.zones,zone,this.linked):[zone]
    if(group&&(!targets.includes(zone)||!targets.length))throw Error('Включите выбранную зону')
    if(group&&typeof request.linked==='boolean'&&request.linked!==this.linked)throw Error('Связь зон изменилась. Проверьте уровни.')
    if(action==='percent'){
      if(!Number.isInteger(value)||value<0||value>100)throw Error('Выберите от 0 до 100%')
      if(!external&&(isLargeRise(this.zones,targets,value)||value===100)&&request.confirmed!==true)throw Error('Подтвердите увеличение громкости')
    }
    const changes=targets.filter(i=>!external||i!==request.skip).map(i=>{
      const req=action==='percent'?{zone:i,action:'volume',value:toVolume(value,this.zones[i],i),confirmed:request.confirmed===true}:{...request,zone:i}
      const cmds=command(req,this.zones)
      return {req,cmds}
    })
    const matches=({req})=>{
      const r=this.zones[req.zone]
      return (req.action==='level'?r.levels[channel]:r[req.action])===req.value
    }
    const apply=changes.filter(c=>!group||!matches(c))
    const commands=group?[...apply.map(c=>c.cmds[0]),...apply.map(c=>c.cmds[1])]:apply[0].cmds
    clearTimeout(this.followTimer)
    const s=this.sock
    this.busy=true
    this.externalSource=external?zone:null
    this.proposal=null
    try {
      if(commands.length)await this.send(commands)
      if(['power','input','mode'].includes(action)){
        this.poll=0
        this.track=null
        this.metaAt=0
      }
      if(action!=='media'){
        const deadline=Date.now()+6800
        while(this.online&&s===this.sock&&!changes.every(matches)&&Date.now()<deadline)await delay(60)
      }
      if(!this.online||s!==this.sock)throw Error(message)
      if(action==='percent'){
        for(const c of changes)if(matches(c))this.zones[c.req.zone].percent=value
      }
      if(['power','volume','percent','mute','level','sleep'].includes(action)&&!changes.every(matches))throw Error('Не все уровни подтверждены. Проверьте фактические значения и ограничения Denon.')
      return this.state()
    } finally{
      this.busy=false
      this.externalSource=null
      if(s===this.sock&&(action==='percent'||action==='volume')){
        for(const c of apply)this.writeGuard.set(c.req.zone,Date.now()+240)
      }
    }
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
