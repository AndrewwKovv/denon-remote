import {blank,activeZones,toVolume,toPercent,isLargeRise,playable,zoneNames} from '../docs/model.mjs'
import {command,readZoneName} from '../receiver.mjs'

// The X5200W reports relative dB even when VolumeDisplay says "Absolute".
export function directRoom(xml,i,mainLimit=98){
  const field=name=>xml.match(new RegExp('<'+name+'>\\s*<value[^>]*>([^<]*)</value>','i'))?.[1].trim()||''
  const power=field('Power').toUpperCase(),mute=field('Mute').toLowerCase(),db=field('MasterVolume')
  if(!['ON','OFF'].includes(power))throw Error('Denon не прислал состояние зоны')
  const volume=/^--(?:\.-)?$/.test(db)?0:/^[+-]?\d+(?:\.\d+)?$/.test(db)?Number(db)+80:null
  const name=readZoneName(xml,i)
  const limit=Number(field('MaxVolume')||field('VolumeMax'))
  const maxVolume=limit>0&&limit<=98?limit:i?98:mainLimit
  const src=field('InputFuncSelect').toUpperCase()
  const input=({'AIRPLAY':'NET','NETWORK':'NET','ONLINE MUSIC':'NET','CBL/SAT':'SAT/CBL','BLU-RAY':'BD',
    'TV AUDIO':'TV','MEDIA PLAYER':'MPLAY','BLUETOOTH':'BT','INTERNET RADIO':'IRADIO','IPOD/USB':'USB/IPOD'})[src]||src
  const mode=field('SurrMode').toUpperCase().replace(/^MULTI CH STEREO$/,'MCH STEREO')||null
  return {power:power==='ON',mute:/^(on|off)$/.test(mute)?mute==='on':null,volume:volume!=null&&volume>=0&&volume<=98?volume:null,
    maxVolume,input,mode,levels:{},sleep:null,src,name}
}
const failure='Нет ответа Denon. Проверьте Wi-Fi, адрес и доступ Scriptable к локальной сети.'
export function directReceiver(io,preferences,{wait=ms=>new Promise(r=>setTimeout(r,ms)),visible=()=>true}={}){
  let {ip,linked=false,mainLimit=98}=preferences
  let zones=blank(),names=['','',''],proposal=null,deliveryError='',recent=0,lastFull=0,queue=Promise.resolve()
  const snap=(online=true,error='')=>({
    ip,linked,mainLimit,online,local:true,zoneNames:[...names],proposal,deliveryError,error,multiMedia:true,
    zones:zones.map(r=>({...r})),track:zones.some(r=>r.power&&r.src==='AIRPLAY')?{src:'AirPlay'}:null
  })
  async function read(i){
    for(let n=0;n<2;n++){
      if(n)await wait(250)
      try{
        const r=directRoom(await io({read:i}),i,mainLimit)
        if(r.name)names[i]=r.name
        const old=zones[i]
        if(old.volume===r.volume&&old.maxVolume===r.maxVolume)r.percent=old.percent
        return zones[i]=r
      }catch{}
    }
    zones[i]=blank()[i]
    return null
  }
  async function status(allowFollow){
    const was=[...zones],stamp=Date.now(),stable=!!lastFull&&stamp-lastFull<5500
    // Never queue a burst of requests to the old HTTP server.
    for(let i=0;i<3;i++){
      if(i)await wait(95)
      await read(i)
    }
    recent=Date.now()
    const full=zones.every(r=>r.power!==null&&(!r.power||r.volume!=null))
    if(!full){
      lastFull=0;proposal=null
      if(zones.every(r=>r.power===null))return snap(false,failure)
      deliveryError='Denon ответил не для всех зон. Перечитываем уровни…'
      return snap()
    }
    if(deliveryError.startsWith('Denon ответил'))deliveryError=''
    lastFull=recent
    const changes=zones.map((r,i)=>r.power&&r.volume!==was[i].volume?i:-1).filter(i=>i>=0)
    const unchanged=zones.every((r,i)=>r.power===was[i].power&&r.input===was[i].input&&r.maxVolume===was[i].maxVolume)
    if(!unchanged||!stable||changes.length)proposal=null
    if(allowFollow&&linked&&stable&&unchanged&&changes.length===1&&visible()&&recent-stamp<3700){
      const idx=changes[0],value=toPercent(zones[idx],idx)
      const others=activeZones(zones,idx,true).filter(i=>i!==idx&&toPercent(zones[i],i)!==value)
      if(others.length&&value!=null){
        if(value===100||isLargeRise(zones,others,value)){proposal=value;return snap()}
        const original=zones[idx].volume
        await wait(235)
        const current=await read(idx)
        if(current?.power&&current.volume===original&&current.input===was[idx].input&&visible()){
          try{await write({action:'percent',zone:idx,linked:true,value},true)}
          catch(e){lastFull=0;deliveryError=e.message}
        }else lastFull=0
      }
    }
    return snap()
  }
  async function write(body,external=false){
    const {action,zone,value,confirmed}=body
    if(![0,1,2].includes(zone))throw Error('Выберите зону')
    if(action==='link'&&typeof value==='boolean'){
      await io({save:{ip,linked:value,mainLimit}})
      linked=value;proposal=null;lastFull=0;deliveryError=''
      return snap()
    }
    const group=action==='percent'||action==='mute'
    if(group&&body.linked!==linked)throw Error('Выбор зон изменился')
    if(group&&linked&&zones.some(r=>r.power===null||(r.power&&r.volume==null)))throw Error('Дождитесь ответа всех зон')
    const ids=group?activeZones(zones,zone,linked):[zone]
    if(!ids.includes(zone)||zones[zone].power==null)throw Error('Проверьте питание зоны')
    if(action==='percent'){
      if(!Number.isInteger(value)||value<0||value>100)throw Error('Выберите от 0 до 100%')
      if((isLargeRise(zones,ids,value)||value===100)&&confirmed!==true)throw Error('Подтвердите громкость')
    }
    if(!['percent','input','power','mode','mute','media','sleep'].includes(action))throw Error('Команда недоступна')
    if(action==='media'&&!playable.includes(zones[zone].input))throw Error('Выберите сетевой вход')
    const plan=ids.map(i=>{
      const before=zones[i]
      const req=action==='percent'?{zone:i,action:'volume',value:toVolume(value,before,i),confirmed}:{action,value,zone:i}
      return {i,before,req,cmd:command(req,zones)[0]}
    })
    if(action==='media'||action==='sleep'){
      await io({command:plan[0].cmd})
      return snap()
    }
    proposal=null;deliveryError=''
    const started=Date.now()
    const failures=[]
    const matches=(r,req)=>r&&r[req.action]===req.value
    const unchanged=(r,before,req)=>r&&r.power===before.power&&r.input===before.input&&r[req.action]===before[req.action]
    const applying=plan.filter(c=>!matches(c.before,c.req)&&(!external||c.i!==zone))
    const allowed=()=>visible()&&Date.now()-started<12000
    for(const entry of applying){
      const {i,req,cmd,before}=entry
      let r=zones[i]
      if(!allowed()){failures.push(i);continue}
      if(group||Date.now()-recent>2500)r=await read(i)
      for(let attempt=0;attempt<(group?3:2);attempt++){
        if(matches(r,req)||!unchanged(r,before,req)||!allowed())break
        // A timeout or an empty HTTP 200 is not an acknowledgement.
        try{await io({command:cmd})}catch{}
        await wait(action==='power'?760:action==='input'?520:190)
        r=await read(i)
        if(matches(r,req)||!unchanged(r,before,req)||!allowed())break
        await wait(320+attempt*150)
        r=await read(i)
      }
      if(!matches(r,req))failures.push(i)
    }
    for(const {i,req} of plan)if(action==='percent'&&matches(zones[i],req))zones[i].percent=value
    recent=0;lastFull=0
    if(failures.length){
      deliveryError='Denon не подтвердил изменение · '+failures.map(i=>names[i]||zoneNames[i]).join(', ')
      throw Error(deliveryError)
    }
    return snap()
  }
  async function serve(url,body){
    if(url==='connect'){
      const limit=Number(body.mainLimit)
      if(!Number.isFinite(limit)||limit<=0||limit>98||limit*2%1)throw Error('Проверьте предел громкости')
      await io({save:{ip:body.ip,linked:false,mainLimit:limit}})
      mainLimit=limit
      ip=body.ip;linked=false;proposal=null;recent=0;lastFull=0;deliveryError='';zones=blank();names=['','','']
      return status(false)
    }
    if(url==='state'){
      if(!ip)return snap(false,'Укажите IP-адрес Denon')
      if(recent&&Date.now()-recent<1500&&zones.some(r=>r.power!==null))return snap()
      return status(true)
    }
    if(url!=='action'||!ip)throw Error('Проверьте подключение к Denon')
    return write(body)
  }
  return (url,body)=>{
    const queued=Date.now()
    const task=queue.then(()=>{
      if(url==='action'&&(!visible()||Date.now()-queued>4000))throw Error('Обновите уровни и повторите')
      return serve(url,body)
    })
    queue=task.catch(()=>{})
    return task
  }
}
