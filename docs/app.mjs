import {inputs, modes, playable, channels, zoneNames as fallbackNames, blank, toVolume, toPercent, activeZones, isLargeRise} from './model.mjs?v=wifi4'
const phoneAPI=window.denonDirect
let zoneNames=[...fallbackNames]
let lastReceiver='',savedNames=['','','']
const roomCaption=i=>['Основная зона','Зона 2','Зона 3'][i]
function refreshZoneNames(){
  const address=state.locked||demo?'':state.ip||''
  const key='denon-zone-names:'+address
  if(address!==lastReceiver){
    lastReceiver=address
    savedNames=['','','']
    if(address){
      try{
        const cache=JSON.parse(previous(key))
        if(Array.isArray(cache))savedNames=savedNames.map((_,i)=>typeof cache[i]==='string'?cache[i].trim().slice(0,40):'')
      }catch{}
    }
  }
  let changed=false
  zoneNames=fallbackNames.map((fallback,i)=>{
    const label=state.zoneNames?.[i]?.trim().slice(0,40)
    if(address&&label&&label!==savedNames[i]){savedNames[i]=label;changed=true}
    return label||savedNames[i]||fallback
  })
  if(changed)remember(key,JSON.stringify(savedNames))
}
let pendingVolume=null,volumeInFlight=false
const pages=location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('preview')
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s))
const icon=name=>'<svg class="ic" aria-hidden="true"><use href="./icons.svg#'+name+'"/></svg>'
const esc=v=>String(v??'').replace(/[<>&"']/g,s=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[s]))
const currentPct=()=>toPercent(state.zones[zone],zone)
const levelLabel=(r,i)=>!r.power?(r.power===false?'Выкл.':'—'):r.mute?'Без звука':r.volume==null?'—':toPercent(r,i)+'%'
const targets=()=>activeZones(state.zones,zone,state.linked)
const levelSnapshot=()=>targets().map(i=>[i,state.zones[i].volume,state.zones[i].maxVolume]).join()
let confirmLevel=null
const modal=$('#modal'), box=$('#content'), dial=$('#dial')
$$('[data-icon]').forEach(i=>i.outerHTML=icon(i.dataset.icon))
const statusText={offline:'Нет связи',online:'В сети',demo:'Демо',waiting:'Поиск',locked:'Вход'}
let initial=true, pairUntil=0, state={zones:blank()}, zone=0, demo=false, waiting=false, latest=0, pop='', timer, drag, hold, desired, errors=0
let room=()=>state.zones[zone]
const sourceTitle=s=>inputs[s]?.[0]||s||'Нет данных'
const good=()=>state.online||demo

function graphics(){
  const point=(a,r)=>[180+r*Math.sin(a*Math.PI/180),180-r*Math.cos(a*Math.PI/180)]
  $('#ticks').innerHTML=Array.from({length:101},(_,i)=>{
    const a=2.76*i-138,b=i%5===0, [x,y]=point(a,162),[u,v]=point(a,b?174:168)
    return '<path d="M'+x+' '+y+' L'+u+' '+v+'" stroke="'+(b?'#829396':'#536268')+'" stroke-width="'+(b?1.8:1.15)+'" stroke-linecap="round"/>'
  }).join('')
  const arc=(f)=>'M'+point(-138,149)+' A149 149 0 '+(f*276>180?1:0)+' 1 '+point(f*276-138,149)
  $('#track').setAttribute('d',arc(1))
  const wave=$('#wave')
  let svg='<svg viewBox="0 0 640 440" preserveAspectRatio="none"><defs><linearGradient id="tint" x1="0%" x2="95%" y1="0%" y2="100%"><stop stop-color="#208288"/><stop offset=".35" stop-color="#45f1cc"/><stop offset=".56" stop-color="#a2ffe4"/><stop offset=".82" stop-color="#13c9cc"/><stop offset="1" stop-color="#2780a9"/></linearGradient><filter id="blur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="13"/></filter></defs>'
  const ribbon=(t,side)=>{
    let a=side?100:75
    return 'M-15 '+(172+a*t)+' C45 '+(96+255*t)+' 72 '+(361-140*t)+' 163 '+(214-75*t)+' S280 285 343 207 S450 '+(319+90*t)+' 532 '+(213-40*t)+' S610 '+(132+250*t)+' 676 '+(150+85*t)
  }
  for(const i of [0.25,0.65])svg+='<path d="'+ribbon(i,0)+'" fill="none" stroke="#1bdebf" stroke-width="33" opacity=".14" filter="url(#blur)"/>'
  for(let i=0;i<48;i++){
    const t=i/47
    svg+='<path d="'+ribbon(t,0)+'" stroke="url(#tint)" stroke-width=".92" opacity="'+(.16+.51*Math.sin(t*Math.PI)**2)+'" fill="none"/>'
  }
  for(let i=0;i<24;i++){
    const t=i/23
    svg+='<path d="M-20 '+(304-t*75)+' C60 '+(298-100*t)+' 115 '+(152-35*t)+' 213 251 S420 150 491 213 S580 '+(330-134*t)+' 660 '+(230-95*t)+'" stroke="#52d9d4" stroke-width=".8" opacity=".20" fill="none"/>'
  }
  wave.innerHTML=svg+'</svg>'
  return (v,max)=>{
    const f=Math.min(1,Math.max(0,(v||0)/max)), [x,y]=point(276*f-138,149)
    $('#arc').setAttribute('d',arc(f))
    $('#tip').setAttribute('cx',x)
    $('#tip').setAttribute('cy',y)
    $$('#ticks path').forEach((el,i)=>el.style.stroke=(i<=100*f&&v!=null?'#65d7c3':''))
  }
}
const draw=graphics()
function reading(n){
  $('#amount').textContent=n==null?'—':String(n)
  dial.setAttribute('aria-valuenow',n??0)
  dial.setAttribute('aria-valuetext',n==null?'Нет данных':n+'%')
  draw(n,100)
}
function updateMix(){
  const joined=!!state.linked
  $('#linked').setAttribute('aria-pressed',joined)
  $('#linked').title=joined?'Регулировать зоны отдельно':'Регулировать все включённые зоны вместе'
  $('#linked').disabled=!good()||state.linked===undefined
  $$('.zone-level').forEach((el,i)=>{
    const r=state.zones[i]
    el.disabled=!good()
    const name=el.querySelector('span')
    if(name.textContent!==zoneNames[i]){name.textContent=zoneNames[i];el.title=zoneNames[i]}
    el.querySelector('b').textContent=levelLabel(r,i)
    el.setAttribute('aria-pressed',i===zone)
    el.setAttribute('aria-label',zoneNames[i]+' · '+levelLabel(r,i))
    if(pop==='zones'){
      const label=$('#zone-label'+i)
      if(label)label.textContent=levelLabel(r,i)
      const title=$('#room-name'+i)
      if(title){
        title.firstChild.nodeValue=zoneNames[i]
        title.lastElementChild.textContent=roomCaption(i)
      }
    }
  })
}
function note(txt){
  const el=$('#toast')
  if(modal.open) modal.append(el)
  else document.body.append(el)
  el.textContent=txt;el.hidden=false
  clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,3200)
}
function show(title,html,key){
  pop=key
  $('#modalName').textContent=title
  box.innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
  $('#close').hidden=!!state.locked
}
function hide(){modal.close();pop=''}
modal.oncancel=e=>{if(state.locked)e.preventDefault()}
modal.onclose=()=>{pop='';document.body.append($('#toast'))}
modal.onclick=e=>{
  if(e.target!==modal||state.locked)return
  const b=modal.getBoundingClientRect()
  if(e.clientY<b.top||e.clientY>b.bottom||e.clientX<b.left||e.clientX>b.right)hide()
}
$('#close').onclick=hide
const row=(key,name,ic,tip='',active=false)=>'<button class="row '+(active?'active':'')+'" data-key="'+esc(key)+'">'+(ic?icon(ic):'')+esc(name)+(tip?'<span>'+esc(tip)+'</span>':'')+icon(active?'check':'chevron-right')+'</button>'
const btn=(key,text,cl='primary')=>'<button class="'+cl+'" data-key="'+key+'">'+text+'</button>'
let tileCache='',noticeCache=''
function paint(){
  refreshZoneNames()
  const r=room(),ok=good(), on=ok && r.power, mv=on&&r.volume!=null
  const seeking=!state.locked&&!ok&&!!state.ip&&state.linked!==undefined&&errors<2
  const status=state.locked?'locked':demo?'demo':ok?'online':state.error?'offline':'waiting'
  if(status!==document.body.dataset.status){
    document.body.dataset.status=status
    $('#connection').innerHTML=icon(status==='demo'?'audio-lines':status==='offline'?'wifi-off':'wifi')+'<span>'+statusText[status]+'</span>'
  }
  const proposal=state.proposal!=null&&state.linked&&state.online&&!demo
  const msg=ok&&!demo&&state.deliveryError&&!proposal?'<span>'+esc(state.deliveryError)+'</span><button data-key="zone">Уровни</button>':proposal?'<span>В другой зоне громкость заметно выше. Выставить '+state.proposal+'% во всех зонах?</span><button data-key="match">Проверить</button>':pages?'<span><strong>Демо · </strong>Управление без ресивера</span><button data-key="welcome">Подключить микшер</button>':demo?'<span><strong>Демо</strong> · Без связи с ресивером</span><button data-key="real">Выйти</button>':seeking?
    '<span>Ищем Denon в домашней сети. Пульт подключится автоматически.</span><button data-key="config">Настроить</button>':state.error&&!ok?
    '<span>'+esc(state.error)+'</span>'+(errors>=2&&localAddress(state.ip,'80')?'<a rel="noreferrer" href="'+endpoint(localAddress(state.ip,'80'),false)+'">Пульт без Mac</a>':'<button data-key="config">Настроить</button>'):''
  if(msg!==noticeCache){$('#banner').innerHTML=msg;$('#banner').hidden=!msg;noticeCache=msg}
  $('#zone span').textContent=zoneNames[zone]
  $('#power').disabled=!ok || r.power==null
  $('#power').setAttribute('aria-pressed',!!on)
  $('#power').setAttribute('aria-label',(on?'Выключить':'Включить')+' зону')
  $('#volume').classList.toggle('off',!on)
  $('#volume').classList.toggle('muted',!!r.mute)
  $('#volume-name').textContent=!ok?'Громкость':r.power===false?'Зона выключена':r.mute?'Звук выключен':state.linked&&targets().length>1?'Все зоны':'Громкость'
  updateMix()
  if(!drag)reading(desired??currentPct())
  dial.setAttribute('aria-disabled',!mv)
  $('#up').disabled=!mv||targets().every(i=>toPercent(state.zones[i],i)>=100)
  $('#down').disabled=!mv||targets().every(i=>toPercent(state.zones[i],i)<=0)
  $('#mute').disabled=!on||r.mute==null
  $('#mute').setAttribute('aria-pressed',!!r.mute)
  $('#mute span').textContent=r.mute?'Вернуть звук':'Без звука'
  $('#mode').disabled=!on
  $('#speakers').disabled=!on
  $('#mode').hidden=!!zone&&!r.mode
  $('#speakers').hidden=!!zone&&!Object.keys(r.levels).length
  $('#quickZone').hidden=!$('#mode').hidden
  $('#quickZone span').textContent=zoneNames[zone]
  $('#iphoneKeys').hidden=!$('#speakers').hidden

  $('#sleep').disabled=!on
  $('#mode span').textContent=({ST:'Стерео',MONO:'Моно','DOLBY SURROUND':'Dolby Surround'})[r.mode]||modes[r.mode]||r.mode||'—'
  $('#sleep span').textContent=r.sleep==null?(phoneAPI?'Задать':'—'):r.sleep?r.sleep+' мин':'Выкл.'
  const airplayActive=state.track?.src==='AirPlay'||/^AirPlay$/i.test(state.track?.title||'')
  const input=(on&&airplayActive&&r.input==='NET')?'AIRPLAY':r.input
  const keys=['AIRPLAY','TV','BT','MPLAY','TUNER','GAME']
  if(input&&inputs[input]&&!keys.includes(input))keys[3]=input
  const tiles=keys.map(k=>'<button class="tile" data-key="in:'+esc(k)+'" aria-pressed="'+(k===input&&!!on)+'" '+(!on&&k!=='AIRPLAY'?'disabled':'')+'>'+icon(inputs[k][1])+'<span>'+esc(k==='SOURCE'?zoneNames[0]:k==='IRADIO'?'Веб-радио':k==='FAVORITES'?'Избранное':sourceTitle(k))+'</span></button>').join('')
  if(tiles!==tileCache){$('#inputs').innerHTML=tiles;tileCache=tiles}
  const track=on&&playable.includes(input)?state.track:null
  $('#title').textContent=!ok?'Denon AVR-X5200W':!on?'Зона выключена':track?.title||sourceTitle(input)
  $('#sub').textContent=!ok?'Ожидание подключения':!on?zoneNames[zone]:track?.artist||(input==='AIRPLAY'?'С iPhone или Mac':'Текущий источник')
  const art=inputs[input]?.[1]||'audio-lines'
  if($('#art').dataset.current!==art){$('#art').innerHTML=icon(art);$('#art').dataset.current=art}
  $('.transport').hidden=!on||!playable.includes(r.input)||!!(zone&&!state.multiMedia&&!demo)
  $('#player').classList.toggle('compact',$('.transport').hidden)
  $('#silentHelp').hidden=!on||demo||input!=='AIRPLAY'||!!track?.title
  $('#buttons').hidden=!$('#iphoneKeys').hidden
  $('#jumpZone').hidden=$('#iphoneKeys').hidden
  $('#jumpZone span').textContent=zoneNames[zone]

  if(pop==='speakers')syncChannels()
  if(pop==='config'&&$('#conText'))$('#conText').textContent=state.online?'Denon подключён':state.error||'Подключение…'
}
async function api(url,body){
  if(phoneAPI)return phoneAPI(url,body)
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),url==='action'?12500:5000)
  try {
    const res=await fetch('/api/'+url,{...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Remote':'1'},body:JSON.stringify(body)}:{}),signal:controller.signal,cache:'no-store'})
    const data=await res.json()
    if(!res.ok)throw Error(data.error||'Ошибка запроса')
    return data
  } catch(e){
    if(['AbortError','TypeError'].includes(e.name)){
      const failed=Error('Нет связи с Mac. Откройте пульт на компьютере и проверьте Wi-Fi.')
      failed.interrupted=true
      throw failed
    }
    throw e
  }
  finally {clearTimeout(timeout)}
}
let polling=false,pairing=false
async function poll(){
  if(pages||demo||waiting||document.hidden||polling||pairing)return
  polling=true
  const seq=++latest
  try{
    const data=await api('state')
    if(seq!==latest)return
    errors=0
    if(data.locked){state={locked:true,zones:blank()};if(!$('#welcome'))lock()}
    else {
      if(!data.online){
        initial=true
        if(state.ip===data.ip&&!data.error&&state.error)data.error=state.error
      }
      state=data
      if($('#welcome'))leaveSetup()
      if(initial&&state.online&&!drag&&state.zones.every(r=>r.power!=null)){
        const active=state.zones.findIndex(r=>r.power)
        if(active>=0)zone=active
        initial=false
      }
      if(pop==='phone'&&pairUntil&&state.local&&data.pairUntil!==undefined&&data.pairUntil!==pairUntil){
        pairUntil=0
        box.innerHTML='<p>Код использован или заменён. Можно создать новый код для другого устройства.</p>'+btn('renew','Создать новый код')
      }
    }
    paint()
  }catch(e){if(seq===latest&&++errors>=2){state={...state,error:e.message,online:false,zones:blank()};paint()}}
  finally{polling=false}
}
function example(){
  demo=true
  latest++
  const zones=blank().map((r,i)=>({...r,input:['AIRPLAY','TUNER','TV'][i],power:true,volume:toVolume(48,r,i),percent:48,mute:false,sleep:0,levels:i?{FL:0,FR:0}:{FL:0,FR:0,C:1,SW:-2,SL:-.5,SR:-.5},mode:i?'ST':'STEREO'}))
  state={...state,zones,track:null,linked:true,proposal:null}
  zone=0;hide();paint()
}
function mimic(req){
  const r=room()
  if(req.action==='link')state.linked=req.value
  else if(req.action==='percent'){
    for(const i of targets()){
      const dest=state.zones[i]
      dest.volume=toVolume(req.value,dest,i)
      dest.percent=req.value
    }
  }
  else if(req.action==='mute'){for(const i of targets())state.zones[i].mute=req.value}
  else if(req.action==='media')note('Демо · '+({play:'Воспроизведение',pause:'Пауза',prev:'Предыдущий трек',next:'Следующий трек'})[req.value])
  else if(req.action==='level')r.levels[req.channel]=req.value
  else{
    r[req.action]=req.value
    if(req.action==='sleep')r.until=req.value?Date.now()+req.value*60000:null
    if(req.action==='power'&&!r.power){r.until=null;r.sleep=0}
  }
}
const pause=ms=>new Promise(done=>setTimeout(done,ms))
async function deliver(req){
  if(!state.reliable||req.action==='media')return api('action',req)
  const id=Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('')
  const frame={...req,id,session:state.session}
  const began=Date.now()
  try{return await api('action',frame)}
  catch(e){
    if(!e.interrupted||Date.now()-began>3500)throw e
    await pause(260)
    const observed=await api('state')
    if(!observed.online||observed.session!==frame.session||Date.now()-began>4000)throw e
    // Same request ID returns the first response if the original already reached the Mac.
    return api('action',frame)
  }
}
async function act(action,value,channel,confirmed=false){
  if(waiting||!good())return
  const req={action,value,channel,zone,linked:state.linked,confirmed}
  if(demo){mimic(req);desired=null;paint();return}
  latest++
  waiting=true
  volumeInFlight=action==='percent'
  const busyTimer=setTimeout(()=>{$('#connection span').textContent='Проверяем'},450)
  try{
    state=await deliver(req)
    if(action==='media'||(phoneAPI&&action==='sleep'))note('Команда отправлена')
  }catch(e){
    stopHold()
    pendingVolume=null
    note(e.message)
    setTimeout(poll,0)
  } finally{
    clearTimeout(busyTimer)
    waiting=false
    volumeInFlight=false
    const next=pendingVolume
    pendingVolume=null
    desired=null
    paint()
    $('#connection span').textContent=statusText[document.body.dataset.status]
    if(next&&next.zone===zone&&next.linked===state.linked&&next.targets===targets().join()&&!document.hidden&&Date.now()-next.time<3000){
      change(next.target)
    }
  }
}
function change(n,approved=false){
  if(!good()||!room().power||room().volume==null||!Number.isFinite(n))return
  const target=Math.min(100,Math.max(0,Math.round(n)))
  if(waiting){
    if(!volumeInFlight)return
    pendingVolume={target,zone,linked:state.linked,targets:targets().join(),time:Date.now()}
    desired=target
    reading(target)
    return
  }
  if(targets().every(i=>toPercent(state.zones[i],i)===target))return reading(currentPct())
  if(!approved&&!demo&&(isLargeRise(state.zones,targets(),target)||target===100&&targets().some(i=>toPercent(state.zones[i],i)<100))){
    stopHold()
    confirmLevel={target,zone,linked:state.linked,affected:levelSnapshot()}
    reading(currentPct())
    const levels=targets().map(i=>'<div class="level-confirm"><span>'+esc(zoneNames[i])+'</span><b>'+toPercent(state.zones[i],i)+'% → '+target+'%</b></div>').join('')
    show('Громкость '+target+'%',levels+'<p>Звук может стать очень громким. Убедитесь, что все в комнате готовы.</p>'+btn('volumeOk','Установить '+target+'%')+btn('cancelVolume','Отмена','secondary'),'loud')
    return
  }
  desired=target;reading(target)
  act('percent',target,undefined,approved)
}
async function linkZones(){
  if(waiting||!good())return
  const enable=!state.linked
  if(pop==='zones')hide()
  await act('link',enable)
  if(!good()||state.linked!==enable)return
  if(enable&&!room().power&&targets().length){zone=targets()[0];paint()}
  note(enable?'Общая громкость для включённых зон':'У каждой зоны своя громкость')
}
$('#linked').onclick=linkZones
function stopHold(){clearTimeout(hold);hold=null}
for(const [id,diff] of [['up',1],['down',-1]]){
 const el=$('#'+id)
 el.onpointerdown=e=>{
   if(e.button!==0)return
   e.preventDefault();stopHold()
   el.setPointerCapture(e.pointerId)
   const start=Date.now()
   const step=()=>{
     if(Date.now()-start>4400||document.hidden||modal.open||el.disabled)return stopHold()
     change((desired??currentPct())+diff)
     hold=setTimeout(step,Date.now()-start<100?430:145)
   }
   step()
 }
 el.onclick=e=>{if(!e.detail)change((desired??currentPct())+diff)}
 el.onpointerup=el.onlostpointercapture=el.onpointercancel=stopHold
}
dial.onpointerdown=e=>{
  if(e.button!==0||drag||(waiting&&!volumeInFlight)||dial.getAttribute('aria-disabled')==='true')return
  const b=dial.getBoundingClientRect()
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx:b.x+b.width/2,cy:b.y+b.height/2,start:desired??currentPct(),value:desired??currentPct(),zone}
  drag.edge=Math.hypot(drag.x-drag.cx,drag.y-drag.cy)>b.width*.345
  dial.setPointerCapture(e.pointerId)
}
dial.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return
  const {x,y,cx,cy,start,edge}=drag
  if(!drag.moved && Math.hypot(x-e.clientX,y-e.clientY)<4)return
  drag.moved=true
  let value=start+((y-e.clientY)+(e.clientX-x)*.35)/6
  if(edge){
    const a=Math.atan2(e.clientX-cx,cy-e.clientY)*180/Math.PI
    if(Math.abs(a)>155)return
    value=(100*(138+a))/276
  }
  drag.value=Math.min(100,Math.max(0,Math.round(value)))
  reading(drag.value)
}
dial.onpointerup=e=>{
  if(!drag||e.pointerId!==drag.id)return
  const last=drag;drag=null
  if(last.zone===zone&&last.moved)change(last.value)
  else paint()
}
dial.onpointercancel=dial.onlostpointercapture=()=>{drag=null;paint()}
dial.onkeydown=e=>{
  if(['Home','End'].includes(e.key)){e.preventDefault();return change(e.key==='Home'?0:100)}
  if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key))return
  e.preventDefault()
  change((desired??currentPct())+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1))
}
window.onblur=stopHold
document.onvisibilitychange=()=>{stopHold();drag=null;if(document.hidden)pendingVolume=null;else poll()}
$('#mute').onclick=()=>act('mute',!room().mute)
$('#power').onclick=()=>act('power',!room().power)
$$('[data-media]').forEach(el=>el.onclick=()=>act('media',el.dataset.media))
function settings(){
  if(phoneAPI)return show('Настройки',row('config','Подключение','wifi',state.ip||'')+row('zone','Зоны прослушивания','house',zoneNames[zone])+row('airplay','Музыка по AirPlay','airplay')+
    '<p class="hint">iPhone подключается к Denon напрямую. Синхронизация изменений с ручки или по AirPlay действует, пока микшер открыт. Общий режим выбирается на этом телефоне.</p>','settings')
  if(pages&&!demo)return show('Настройки',row('bridge','Подключить микшер','monitor')+row('airplay','Музыка по AirPlay','airplay')+row('tryDemo','Попробовать демо','audio-lines')+row('avrForm','Встроенный пульт без Mac','arrow-up-right'),'settings')
  if(pages)return show('Настройки',row('welcome','Подключить микшер','wifi')+row('zone','Зона прослушивания','house',zoneNames[zone])+row('buttons','Кнопки iPhone','volume-2')+row('demo','Сбросить демо','rotate-ccw')+'<p class="hint">Демо работает в этом браузере. Изменения не передаются на ресивер.</p>','settings')
  show('Настройки',row('config','Подключение','wifi',state.ip||'')+directLink(state.ip)+row('zone','Зона прослушивания','house',zoneNames[zone])+row('phone',state.local?'Подключить телефон':'Пульт на телефоне','smartphone')+row('buttons','Кнопки iPhone','volume-2')+
    (state.local&&!state.homeAccess?row('revoke','Отключить телефоны','log-out'):'')+row(demo?'real':'demo',demo?'Выйти из демо':'Попробовать демо','audio-lines')+
    '<p class="hint">Denon AVR-X5200W · 100% — максимум зоны с учётом ограничений Denon</p>','settings')
}
function config(){
  if(phoneAPI)return show('Подключение','<h3>iPhone → Denon</h3><p id="conText">'+esc(state.online?'Denon подключён':state.error||'Подключение…')+'</p>'+
    '<label for="ip">IP-адрес ресивера</label><p><input id="ip" inputmode="decimal" autocomplete="off" value="'+esc(state.ip)+'"></p>'+
    '<label for="limit">Верхняя граница шкалы «'+esc(zoneNames[0])+'»</label><p><input id="limit" inputmode="decimal" autocomplete="off" value="'+esc(state.mainLimit||98)+'"></p>'+
    '<p>Denon может менять предел основной зоны в зависимости от настроек. Укажите максимум абсолютной шкалы Denon, до 98. После сохранения зоны регулируются отдельно.</p>'+
    btn('connect','Сохранить и подключиться')+'<p>Проверьте Wi-Fi и разрешите Scriptable доступ к локальной сети. Адрес Denon указан в меню «Сеть → Информация».</p>','config')
  show('Подключение','<h3>Denon AVR-X5200W</h3><p id="conText">'+esc(state.online?'Denon подключён':state.error||'Подключение…')+'</p>'+
    (state.local?'<label for="ip">IP-адрес ресивера</label><p><input id="ip" inputmode="decimal" autocomplete="off" value="'+esc(state.ip)+'"></p>'+btn('connect','Подключить'):'<p>Для смены адреса откройте настройки пульта на Mac.</p>')+
    '<p>Подключите Mac и ресивер к одной сети. На Denon откройте <b>Setup → Сеть → Информация</b> и сверьте IP-адрес. В разделе <b>Сеть → IP Контроль</b> выберите «Всегда включен».</p><p>Если нет связи, закройте другие пульты и проверьте доступ к локальной сети в настройках конфиденциальности macOS.</p>'+directLink(state.ip)+
    btn(demo?'real':'demo',demo?'Выйти из демо':'Попробовать без ресивера','secondary'),'config')
}
function zones(){
  const items=zoneNames.map((name,i)=>'<button class="row '+(zone===i?'active':'')+'" data-key="z:'+i+'">'+icon(i?'speaker':'house')+'<b class="room-name" id="room-name'+i+'">'+esc(name)+'<small>'+esc(roomCaption(i))+'</small></b><span id="zone-label'+i+'">'+levelLabel(state.zones[i],i)+'</span>'+icon(zone===i?'check':'chevron-right')+'</button>').join('')
  show('Зоны прослушивания',items+row('linkZones','Все зоны','link-2',state.linked?'Вкл.':'Выкл.',!!state.linked)+
    '<p>Включите «Все зоны», чтобы менять громкость сразу в трёх зонах. Для раздельной регулировки выключите «Все зоны» и выберите нужную зону. Уровни изменятся только при следующей регулировке. Питание и выбор источника остаются раздельными. Выключенные зоны не затрагиваются.</p><p>100% соответствует верхней границе шкалы каждой зоны. Ограничения ресивера сохраняются.</p>','zones')
}
function airplay(){
  show('Музыка по AirPlay','<p>Пульт меняет настройки Denon. Музыку передаёт устройство, на котором она играет. Перед подключением убавьте громкость. Проверьте, что трек воспроизводится и счётчик времени движется.</p><h3>С iPhone</h3><p>Откройте Пункт управления, нажмите значок AirPlay в плеере и выберите <b>Denon AVR-X5200W</b>. Если после перезагрузки звука нет, выберите «iPhone», затем снова Denon и нажмите воспроизведение. Во время воспроизведения регулируйте громкость боковыми кнопками iPhone. Они управляют выходом iPhone, а не отдельной зоной.</p><h3>С Mac</h3><p>Откройте <b>Пункт управления → Звук</b> и выберите Denon. Если счётчик песни идёт, но звука нет, убавьте громкость в плеере, выберите динамики Mac и снова выберите Denon в этом меню.</p><p>Для звука из нескольких комнат включите нужные зоны и выберите в них «Сеть». В основной зоне режим «Многоканальное стерео» распределяет музыку по колонкам.</p>','airplay')
}
const buttons=airplay
async function phone(renew=false){
  pairUntil=0
  if(pages)return landing()
  if(state.homeAccess){
    const params=new URLSearchParams({avr:state.ip||'',max:state.zones[0]?.maxVolume||98})
    const link='https://andrewwkovv.github.io/denon-remote/iphone.html#'+params
    const href=state.homeURL||location.origin+'/'
    return show('Микшер на телефоне','<p>Откройте сайт на телефоне в домашней сети Wi-Fi. Код и QR не нужны. Для работы микшера оставьте Mac включённым.</p>'+
      '<a class="primary launch" href="https://andrewwkovv.github.io/denon-remote/" target="_blank" rel="noreferrer">Открыть сайт</a>'+
      '<a class="row lan-link" rel="noreferrer" target="_blank" href="'+link+'">'+icon('smartphone')+'Микшер на iPhone без Mac'+icon('chevron-right')+'</a>'+
      '<p>Прямой адрес для Safari</p><p class="code">'+esc(href)+'</p><p class="hint">Все устройства в этой домашней сети могут управлять звуком. Настройки подключения доступны только с Mac.</p>'+row('buttons','Нет звука по AirPlay?','airplay'),'phone')
  }
  if(!state.local)return show('Микшер на телефоне','<p>Для быстрого доступа откройте эту страницу в Safari, нажмите «Поделиться» и выберите «На экран Домой». Если появится запрос на код, получите его в разделе «На телефон» на Mac.</p><p>Для работы веб-пульта оставьте Mac включённым, а окно пульта в Терминале открытым.</p>'+row('buttons','Кнопки iPhone','smartphone'),'phone')
  show('На телефон','<p>Создаём код…</p>','phone')
  try{
    const pair=await api('pair',{renew:renew===true})
    pairUntil=pair.until
    if(pop!=='phone')return
    box.innerHTML='<p>Откройте такой же микшер на телефоне. Подключитесь к тому же Wi-Fi и отсканируйте QR-код камерой iPhone.</p><div class="pair">'+pair.svg+'</div><p class="hint">Или откройте <b>'+esc(pair.url)+'</b><br>и введите одноразовый код</p><div class="pin">'+esc(pair.pin)+'</div><p class="hint">Код действует 3 минуты для одного устройства. Оставьте Mac включённым и не закрывайте Терминал.</p>'+row('renew','Обновить код','refresh-cw')+row('buttons','Кнопки iPhone','smartphone')
  }catch(e){if(pop==='phone')box.innerHTML='<p class="warn">'+esc(e.message)+'</p>'+btn('phone','Повторить')}
}
function lock(error=''){
  state={locked:true,zones:blank()}
  const content='<h2>Подключить телефон</h2><p>На Mac нажмите «На телефон». Введите код из этого окна или отсканируйте QR-код камерой iPhone.</p>'+
    '<input aria-label="Код с Mac" id="pin" inputmode="numeric" placeholder="Код с Mac" maxlength="6" autocomplete="one-time-code" enterkeyhint="go">'+
    '<p role="alert" class="warn" id="pairError" '+(error?'':'hidden')+'>'+esc(error)+'</p>'+btn('unlock','Открыть микшер')
  setup(content,'Вход')
  $('#pin').onkeydown=e=>{if(e.key==='Enter')unlock(e.target.value.trim())}
  $('#pin').oninput=e=>{e.target.value=e.target.value.replace(/[^0-9]/g,'').slice(0,6)}
}
async function unlock(code){
  if(pairing)return
  if($('#pin')&&!/^\d{6}$/.test(code)){
    $('#pairError').hidden=false
    $('#pairError').textContent='Введите шесть цифр с экрана Mac.'
    return
  }
  latest++
  pairing=true
  const button=$('[data-key="unlock"]')
  if(button)button.disabled=true
  try{
    await api('unlock',{code})
    state={zones:blank()}
    initial=true
    leaveSetup()
    paint()
  }catch(e){lock(e.message);return}
  finally{pairing=false}
  await poll()
}
function speakerMenu(){
  const levels=room().levels
  const lines=Object.keys(levels).map(c=>'<div class="step"><span>'+esc(channels[c]||c)+'</span><button aria-label="Тише '+esc(c)+'" data-key="channel:'+esc(c)+':-0.5">'+icon('minus')+'</button><output id="out'+esc(c)+'"></output><button aria-label="Громче '+esc(c)+'" data-key="channel:'+esc(c)+':0.5">'+icon('plus')+'</button></div>').join('')
  show('Уровни колонок',lines?'<p>Баланс каналов. 50% — исходный уровень, 0% и 100% — крайние значения коррекции. Для отключения звука используйте кнопку «Без звука».</p>'+lines:'<p>Ресивер пока не сообщил уровни каналов для этого входа. Убедитесь, что основная зона включена.</p>'+btn('speakers','Обновить'),'speakers')
  syncChannels()
}
function syncChannels(){
  for(const [ch,value] of Object.entries(room().levels)){
    const out=$('#out'+ch)
    if(!out)continue
    out.textContent=Math.round((value+12)*100/24)+'%'
    out.previousElementSibling.disabled=value<=-12
    out.nextElementSibling.disabled=value>=12
  }
}
function allInputs(){
  show('Источник звука',Object.entries(inputs).filter(([id])=>zone||id!=='SOURCE').map(([id,[label,ic]])=>row('in:'+id,id==='SOURCE'?'Как в зоне «'+zoneNames[0]+'»':label,ic,'',room().input===id)).join(''),'inputs')
}
function modeMenu(){show('Режим звука',Object.entries(zone?{ST:'Стерео',MONO:'Моно'}:modes).map(([v,n])=>row('mode:'+v,n,'audio-lines','',room().mode===v)).join('')+'<p>Доступные режимы зависят от сигнала и конфигурации колонок.</p>','modes')}
function sleepMenu(){
  show('Таймер сна','<p>Через выбранное время ресивер выключит эту зону.</p>'+[0,10,15,20,30,45,60,90,120].map(v=>row('sleep:'+v,v?v+' мин':'Выкл.','moon','',room().sleep===v)).join(''),'timer')
}
$('#phone').onclick=phone
$('#settings').onclick=settings
$('#connection').onclick=()=>pages?(demo?landing():bridge()):demo?settings():config()
$('#zone').onclick=zones
$('#quickZone').onclick=zones
$('#jumpZone').onclick=zones
$('#iphoneKeys').onclick=airplay
$('#all').onclick=allInputs
$('#mode').onclick=modeMenu
$('#sleep').onclick=sleepMenu
$('#speakers').onclick=speakerMenu
$('#buttons').onclick=buttons
box.onkeydown=e=>{
  if(e.key==='Enter'&&e.target.id==='avrIP')enterAVR()
  if(e.key==='Enter'&&e.target.id==='ip')$('[data-key="connect"]').click()
}
document.addEventListener('click',async e=>{
 const key=e.target.closest('button[data-key]')?.dataset.key
 if(!key)return
 const [action,value,delta]=key.split(':')
 try {
   if(action==='linkZones')return linkZones()
   if(action==='cancelVolume'){confirmLevel=null;hide();paint();return}
   if(action==='match'&&state.proposal!=null){
     if(!room().power||room().volume==null){
       const active=targets()[0]
       if(active===undefined)return
       zone=active
       paint()
     }
     return change(state.proposal)
   }
   if(action==='volumeOk'){
     const old=confirmLevel
     confirmLevel=null
     hide()
     if(!old||old.zone!==zone||old.linked!==state.linked||old.affected!==levelSnapshot())return note('Уровни или состав зон изменились. Проверьте уровни ещё раз.')
     return change(old.target,true)
   }
   if(action==='tryDemo'&&pages){
     leaveSetup()
     return example()
   }
   if(action==='welcome')return landing()
   if(action==='avrForm')return avrForm()
   if(action==='openAVR')return enterAVR()
   if(action==='bridge')return bridge()
   if(action==='editMac'){remember('denon-local-host','');updateFragment('mac','');return landing()}
   if(action==='openBridge')return openBridge()
   if(action==='renew')return phone(true)
   if(action==='phone')return phone()
   if(action==='buttons')return buttons()
   if(action==='airplay')return airplay()
   if(action==='config')return pages?bridge():config()
   if(action==='zone')return zones()
   if(action==='demo'&&!waiting)return example()
   if(action==='speakers')return speakerMenu()
   if(action==='real'){demo=false;initial=true;zone=0;state={local:state.local,ip:state.ip,zones:blank()};hide();paint();return poll()}
   if(action==='revoke')return show('Отключить телефоны','<p>На всех телефонах потребуется заново ввести код с этого Mac. Звук на ресивере не изменится.</p>'+btn('confirm','Отключить'),'revoke')
   if(action==='confirm'){await api('revoke',{});hide();note('Доступ с телефонов отключён');return}
   if(action==='connect'){
     const data=await api('connect',{ip:$('#ip').value.trim(),mainLimit:$('#limit')?.value.replace(',','.')})
     if(phoneAPI&&data.online){hide();initial=true;note('Denon подключён')}
     latest++;demo=false;state=data;paint();return
   }
   if(action==='unlock')return unlock($('#pin').value.trim())
   if(action==='z'){if(waiting||!good())return;initial=false;zone=Number(value);hide();paint();return}
   if(action==='channel')return act('level',room().levels[value]+Number(delta)*(zone?2:1),value)
   if(action==='in'&&value==='AIRPLAY')return airplay()
   if(!good())return config()
   if(!room().power)return note('Сначала включите зону')
   if(action==='in'){hide();return act('input',value)}
   if(action==='mode'||action==='sleep'){hide();return act(action,action==='sleep'?Number(value):value)}
 }catch(e){note(e.message)}
})
function localAddress(value,port){
  const raw=String(value||'').trim().replace(/^http:\/\//i,'').replace(/\/$/,'')
  const host=port==='5213'?raw.replace(/:521[023]$/,''):raw.endsWith(':'+port)?raw.slice(0,-(port.length+1)):raw
  if(!/^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host))return ''
  const parts=host.split('.')
  return parts.length===4&&parts.every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&Number(n)<=255)?host:''
}
function remember(key,ip){
  try{localStorage.setItem(key,ip)}catch{}
}
function previous(key){
  try{return localStorage.getItem(key)||''}catch{return ''}
}
function endpoint(ip,mac){
  return 'http://'+ip+(mac?':5213':'')+'/'
}
function directLink(ip){
  const addr=localAddress(ip,'80')
  return addr?'<a class="row lan-link" href="'+endpoint(addr,false)+'" rel="noreferrer">'+icon('wifi')+'Пульт Denon без Mac<span>'+addr+'</span>'+icon('arrow-up-right')+'</a>':''
}
function leaveSetup(){
  $('#welcome')?.remove()
  document.body.classList.remove('landing')
  $('#dial').removeAttribute('inert')
  if(modal.open)hide()
}
function setup(content,status){
  leaveSetup()
  document.body.classList.add('landing')
  paint()
  const welcome=document.createElement('section')
  welcome.id='welcome'
  welcome.className='panel'
  welcome.setAttribute('aria-label','Подключение микшера')
  welcome.innerHTML=content
  $('main').append(welcome)
  $('#dial').setAttribute('inert','')
  $('#connection span').textContent=status
}
function macAddress(){
  const hash=new URLSearchParams(location.hash.slice(1))
  return localAddress(hash.get('mac')||previous('denon-local-host'),'5213')
}
function landing(){
  if(!pages)return
  demo=false
  state={zones:blank()}
  zone=0
  const mac=macAddress()
  const enter=mac?'<p>Подключитесь к той же сети Wi-Fi, что и Mac. Микшер откроется через компьютер.</p>'+
    '<a id="macDoor" class="primary launch" rel="noreferrer" href="'+endpoint(mac,true)+'">Открыть микшер'+icon('chevron-right')+'</a>'+
    '<button class="edit-ip" data-key="editMac">Изменить адрес Mac · '+mac+'</button>':
    '<p>Подключитесь к домашнему Wi-Fi. Для работы микшера оставьте Mac включённым и откройте на нём пульт.</p>'+
    '<a id="localDoor" class="primary launch" rel="noreferrer" href="'+bonjourURL+'">Открыть микшер'+icon('chevron-right')+'</a>'+
    '<details id="manual"><summary class="edit-ip">Ввести адрес Mac вручную</summary><input aria-label="Адрес Mac" id="macIP" autocomplete="off" placeholder="IP-адрес Mac" inputmode="decimal" enterkeyhint="go">'+
    '<p role="alert" class="warn" id="badMac" hidden>Нужен адрес Mac из окна «На телефон».</p>'+btn('openBridge','Подключиться по адресу')+'</details>'
  const receiverIP=localAddress(new URLSearchParams(location.hash.slice(1)).get('avr')||previous('denon-avr'),'80')
  const iosLink='<a class="row lan-link" href="./iphone.html'+(receiverIP?'#avr='+receiverIP:'')+'">'+icon('smartphone')+'Микшер на iPhone без Mac'+icon('chevron-right')+'</a>'
  const fallback=receiverIP?directLink(receiverIP):'<button class="row lan-link" data-key="avrForm">'+icon('wifi')+'Встроенный пульт без Mac'+icon('chevron-right')+'</button>'
  setup('<h2>Микшер по Wi-Fi</h2>'+enter+'<div class="fallback">'+iosLink+fallback+'</div>'+
    '<div class="setup-actions"><a class="on-mac" href="http://127.0.0.1:5213/" rel="noreferrer">'+icon('monitor')+'На этом Mac</a>'+
    '<button data-key="airplay">'+icon('airplay')+'Нет звука?</button></div>', 'Подключение')
  if(mac)$('#macDoor').onclick=()=>remember('denon-local-host',mac)
  else $('#macIP').onkeydown=e=>{if(e.key==='Enter')openBridge()}
}
function avrForm(){
  const url=new URLSearchParams(location.hash.slice(1))
  const avr=localAddress(url.get('avr')||previous('denon-avr'),'80')
  show('Пульт Denon без Mac','<p>Встроенный пульт работает в домашней сети даже при выключенном Mac. В нём нет общего регулятора трёх зон. На ресивере откройте <b>Setup → Сеть → Информация</b>. Введите IP-адрес Denon. В браузере откроется встроенный пульт ресивера.</p><label for="avrIP">IP-адрес Denon</label><input id="avrIP" inputmode="decimal" autocomplete="off" placeholder="Адрес из меню «Сеть»" value="'+avr+'"><p id="badAvr" class="warn" hidden>Проверьте адрес. Нужен локальный IPv4-адрес ресивера.</p>'+btn('openAVR','Открыть пульт Denon')+'<p>Адрес запомнит только этот браузер. Если страница не открывается, проверьте доступ браузера к локальной сети и настройку «IP Контроль» на Denon.</p>','avr')
}
function enterAVR(){
  const ip=localAddress($('#avrIP').value,'80')
  if(!ip){$('#badAvr').hidden=false;return}
  remember('denon-avr',ip)
  updateFragment('avr',ip)
  landing()
  location.assign(endpoint(ip,false))
}
function updateFragment(key,value){
  const hash=new URLSearchParams(location.hash.slice(1))
  if(hash.has(key)){
    hash.set(key,value)
    history.replaceState(null,'',location.pathname+location.search+'#'+hash)
  }
}
function bridge(){
  if(!pages)return
  landing()
  if($('#manual'))$('#manual').open=true
  $('#macIP')?.focus()
}
function openBridge(){
  const raw=localAddress($('#macIP').value,'5213')
  const avr=localAddress(new URLSearchParams(location.hash.slice(1)).get('avr')||previous('denon-avr'),'80')
  if(!raw||raw===avr){
    $('#badMac').hidden=false
    $('#badMac').textContent=raw===avr&&raw?'Это адрес ресивера. Введите адрес Mac из окна «На телефон».':'Введите локальный IPv4-адрес Mac из окна «На телефон».'
    return
  }
  remember('denon-local-host',raw)
  updateFragment('mac',raw)
  landing()
  location.assign(endpoint(raw,true))
}
const bonjourURL='http://denon-mixer.local:5213/'
if(pages){
  document.body.classList.add('pages')
  $('#phone span').textContent='Подключить'
  $('#phone').setAttribute('aria-label','Подключить')
  landing()
  window.addEventListener('hashchange',landing)
  // Top-level navigation is supported by Safari even when HTTPS cannot fetch local HTTP APIs.
  const touchPhone=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||navigator.maxTouchPoints>1
  const options=new URLSearchParams(location.search)
  const manual=options.has('setup')||options.has('preview')
  const returned=performance.getEntriesByType('navigation')[0]?.type==='back_forward'
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1)
  const preference=previous('denon-prefer-phone')
  if(!manual&&!returned&&!options.has('open')&&(options.has('iphone')||preference==='1'||(ios&&preference!=='mac'&&!new URLSearchParams(location.hash.slice(1)).has('mac')))){
    const address=localAddress(previous('denon-avr'),'80')
    location.replace('./iphone.html'+(location.hash||(address?'#avr='+address:'')))
  }else if(!manual&&!returned&&(touchPhone||macAddress()||options.has('open'))){
    const dest=macAddress()?endpoint(macAddress(),true):bonjourURL
    if(macAddress())remember('denon-local-host',macAddress())
    history.replaceState(null,'',location.pathname+'?setup'+location.hash)
    location.assign(dest)
  }
}else{
if(phoneAPI)$('#phone').hidden=true
paint()
const code=new URLSearchParams(location.hash.slice(1)).get('pair')
if(code){
  history.replaceState(null,'',location.pathname)
  await unlock(code)
}else await poll()
}
setInterval(()=>{
  if(pop==='phone'&&pairUntil&&Date.now()>pairUntil){
    pairUntil=0
    box.innerHTML='<p>Срок действия кода истёк.</p>'+btn('renew','Создать новый код')
  }
  if(!demo)return poll()
  for(const r of state.zones)if(r.until){
    r.sleep=Math.max(0,Math.ceil((r.until-Date.now())/60000))
    if(!r.sleep){r.power=false;r.until=null}
    paint()
  }
},500)
