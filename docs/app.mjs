import {inputs, modes, playable, channels, zoneNames, blank, cap} from './model.mjs'
const pages=location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('preview')
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s))
const icon=name=>'<svg class="ic" aria-hidden="true"><use href="./icons.svg#'+name+'"/></svg>'
const esc=v=>String(v??'').replace(/[<>&"']/g,s=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[s]))
const nums=v=>String(v).replace('-','−').replace('.',',')
const valueOf=v=>v==null?'—':v===0?'−∞':nums(v-80)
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
  const max=Math.max(room().volume||0,cap)
  const val=valueOf(n)
  $('#amount').textContent=val
  $('#amount').classList.toggle('long',val.length>4)
  $('#max').textContent=valueOf(max)
  dial.setAttribute('aria-valuemax',max-80)
  dial.setAttribute('aria-valuenow',(n??0)-80)
  dial.setAttribute('aria-valuetext',n==null?'Нет данных':val+' дБ')
  draw(n,max)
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
  const r=room(),ok=good(), on=ok && r.power, mv=on&&r.volume!=null
  const status=state.locked?'locked':demo?'demo':ok?'online':state.error?'offline':'waiting'
  if(status!==document.body.dataset.status){
    document.body.dataset.status=status
    $('#connection').innerHTML=icon(status==='demo'?'audio-lines':status==='offline'?'wifi-off':'wifi')+'<span>'+statusText[status]+'</span>'
  }
  const msg=pages?'<span><strong>Демо · </strong>Управление без ресивера</span><button data-key="bridge">Подключить Denon</button>':demo?'<span><strong>Демо</strong> · Без связи с ресивером</span><button data-key="real">Выйти</button>':state.error&&!ok?
    '<span>'+esc(state.error)+'</span><button data-key="config">Настроить</button>':''
  if(msg!==noticeCache){$('#banner').innerHTML=msg;$('#banner').hidden=!msg;noticeCache=msg}
  $('#zone span').textContent=zoneNames[zone]
  $('#power').disabled=!ok || r.power==null
  $('#power').setAttribute('aria-pressed',!!on)
  $('#power').setAttribute('aria-label',(on?'Выключить':'Включить')+' зону')
  $('#volume').classList.toggle('off',!on)
  $('#volume').classList.toggle('muted',!!r.mute)
  $('#volume-name').textContent=!ok?'Громкость':r.power===false?'Зона выключена':r.mute?'Звук выключен':'Громкость'
  $('#unit').textContent='дБ'
  if(!drag)reading(desired??r.volume)
  dial.setAttribute('aria-disabled',!mv)
  $('#up').disabled=!mv||r.volume>=cap
  $('#down').disabled=!mv||r.volume<=0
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
  $('#sleep span').textContent=r.sleep==null?'—':r.sleep?r.sleep+' мин':'Выкл.'
  const airplayActive=state.track?.src==='AirPlay'||/^AirPlay$/i.test(state.track?.title||'')
  const input=(on&&airplayActive&&r.input==='NET')?'AIRPLAY':r.input
  const keys=['AIRPLAY','TV','BT','MPLAY','TUNER','GAME']
  if(input&&inputs[input]&&!keys.includes(input))keys[3]=input
  const tiles=keys.map(k=>'<button class="tile" data-key="in:'+esc(k)+'" aria-pressed="'+(k===input&&!!on)+'" '+(!on&&k!=='AIRPLAY'?'disabled':'')+'>'+icon(inputs[k][1])+'<span>'+esc(k==='SOURCE'?'Осн. зона':k==='IRADIO'?'Веб-радио':k==='FAVORITES'?'Избранное':sourceTitle(k))+'</span></button>').join('')
  if(tiles!==tileCache){$('#inputs').innerHTML=tiles;tileCache=tiles}
  const track=on&&playable.includes(input)?state.track:null
  $('#title').textContent=!ok?'Denon AVR-X5200W':!on?'Зона выключена':track?.title||sourceTitle(input)
  $('#sub').textContent=!ok?'Ожидание подключения':!on?zoneNames[zone]:track?.artist||(input==='AIRPLAY'?'С iPhone или Mac':'Текущий источник')
  const art=inputs[input]?.[1]||'audio-lines'
  if($('#art').dataset.current!==art){$('#art').innerHTML=icon(art);$('#art').dataset.current=art}
  $('.transport').hidden=!on||!playable.includes(r.input)||!!(zone&&!state.multiMedia&&!demo)
  $('#player').classList.toggle('compact',$('.transport').hidden)
  $('#buttons').hidden=!$('#iphoneKeys').hidden
  $('#jumpZone').hidden=$('#iphoneKeys').hidden
  $('#jumpZone span').textContent=zoneNames[zone]

  if(pop==='speakers')syncChannels()
  if(pop==='config'&&$('#conText'))$('#conText').textContent=state.online?'Denon подключён':state.error||'Подключение…'
}
async function api(url,body){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000)
  try {
    const res=await fetch('/api/'+url,{...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Remote':'1'},body:JSON.stringify(body)}:{}),signal:controller.signal,cache:'no-store'})
    const data=await res.json()
    if(!res.ok)throw Error(data.error||'Ошибка запроса')
    return data
  } catch(e){throw Error(['AbortError','TypeError'].includes(e.name)?'Нет связи с Mac. Откройте пульт на компьютере и проверьте Wi-Fi.':e.message)}
  finally {clearTimeout(timeout)}
}
async function poll(){
  if(demo||waiting||document.hidden)return
  const seq=++latest
  try{
    const data=await api('state')
    if(seq!==latest)return
    errors=0
    if(data.locked){state={locked:true,zones:blank()};if(pop!=='lock')lock()}
    else {
      state=data
      if(pop==='lock')hide()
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
}
function example(){
  demo=true
  latest++
  const zones=blank().map((r,i)=>({...r,input:['AIRPLAY','TUNER','TV'][i],power:!i,volume:[47.5,35,25][i],mute:false,sleep:0,levels:i?{FL:0,FR:0}:{FL:0,FR:0,C:1,SW:-2,SL:-.5,SR:-.5},mode:i?'ST':'STEREO'}))
  state={...state,zones,track:null}
  zone=0;hide();paint()
}
function mimic(req){
  const r=room()
  if(req.action==='media')note('Демо · '+({play:'Воспроизведение',pause:'Пауза',prev:'Предыдущий трек',next:'Следующий трек'})[req.value])
  else if(req.action==='level')r.levels[req.channel]=req.value
  else{
    r[req.action]=req.value
    if(req.action==='sleep')r.until=req.value?Date.now()+req.value*60000:null
    if(req.action==='power'&&!r.power){r.until=null;r.sleep=0}
  }
}
async function act(action,value,channel){
  if(waiting||!good())return
  const req={action,value,channel,zone}
  if(demo){mimic(req);desired=null;paint();return}
  latest++
  waiting=true
  try{
    state=await api('action',req)
    if(action==='input'&&room().input!==value)note('Denon пока не подтвердил смену источника')
    if(action==='media')note('Команда отправлена')
    if(action==='mode'&&room().mode!==value)note('Текущий режим · '+(modes[room().mode]||room().mode||'—'))
  }catch(e){note(e.message);stopHold();setTimeout(poll,0)}
  finally{waiting=false;desired=null;paint()}
}
function change(n){
  const r=room()
  if(!good()||!r.power||r.volume==null||waiting)return
  const target=Math.min(Math.max(r.volume,cap),Math.max(0,zone?Math.round(n):Math.round(n*2)/2))
  if(target-r.volume>10){note('За один раз можно прибавить не более 10 дБ');reading(r.volume);return}
  if(target===r.volume)return reading(r.volume)
  desired=target;reading(target)
  act('volume',target)
}
function stopHold(){clearTimeout(hold);hold=null}
for(const [id,diff] of [['up',.5],['down',-.5]]){
 const el=$('#'+id)
 el.onpointerdown=e=>{
   if(e.button!==0)return
   e.preventDefault();stopHold()
   el.setPointerCapture(e.pointerId)
   const start=Date.now()
   const step=()=>{
     if(Date.now()-start>4400||document.hidden||el.disabled)return stopHold()
     change(room().volume+diff*(zone?2:1))
     hold=setTimeout(step,Date.now()-start<100?430:145)
   }
   step()
 }
 el.onclick=e=>{if(!e.detail)change(room().volume+diff*(zone?2:1))}
 el.onpointerup=el.onlostpointercapture=el.onpointercancel=stopHold
}
dial.onpointerdown=e=>{
  if(e.button!==0||drag||waiting||dial.getAttribute('aria-disabled')==='true')return
  const b=dial.getBoundingClientRect()
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx:b.x+b.width/2,cy:b.y+b.height/2,start:room().volume,value:room().volume,zone}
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
    value=(Math.max(start,cap)*(138+a))/276
  }
  drag.value=Math.min(Math.max(start,cap),start+10,Math.max(0,zone?Math.round(value):Math.round(value*2)/2))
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
  if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key))return
  e.preventDefault()
  change(room().volume+(['ArrowUp','ArrowRight'].includes(e.key)?.5:-.5)*(zone?2:1))
}
window.onblur=stopHold
document.onvisibilitychange=()=>{stopHold();drag=null;if(!document.hidden)poll()}
$('#mute').onclick=()=>act('mute',!room().mute)
$('#power').onclick=()=>act('power',!room().power)
$$('[data-media]').forEach(el=>el.onclick=()=>act('media',el.dataset.media))
function settings(){
  if(pages)return show('Настройки',row('bridge','Подключить Denon','wifi')+row('zone','Зона прослушивания','house',zoneNames[zone])+row('buttons','Кнопки iPhone','volume-2')+row('demo','Сбросить демо','rotate-ccw')+'<p class="hint">Демо работает в этом браузере. Изменения не передаются на ресивер.</p>','settings')
  show('Настройки',row('config','Подключение','wifi',state.ip||'')+row('zone','Зона прослушивания','house',zoneNames[zone])+row('phone',state.local?'Подключить телефон':'Пульт на телефоне','smartphone')+row('buttons','Кнопки iPhone','volume-2')+
    (state.local?row('revoke','Отключить телефоны','log-out'):'')+row(demo?'real':'demo',demo?'Выйти из демо':'Попробовать демо','audio-lines')+
    '<p class="hint">Denon AVR-X5200W · Предел веб-пульта −10 дБ</p>','settings')
}
function config(){
  show('Подключение','<h3>Denon AVR-X5200W</h3><p id="conText">'+esc(state.online?'Denon подключён':state.error||'Подключение…')+'</p>'+
    (state.local?'<label for="ip">IP-адрес ресивера</label><p><input id="ip" inputmode="decimal" autocomplete="off" value="'+esc(state.ip)+'"></p>'+btn('connect','Подключить'):'<p>Для смены адреса откройте настройки пульта на Mac.</p>')+
    '<p>Подключите Mac и ресивер к одной сети. На Denon откройте <b>Setup → Сеть → Информация</b> и сверьте IP-адрес. В разделе <b>Сеть → IP Контроль</b> выберите «Всегда включен».</p><p>Если нет связи, закройте другие пульты и проверьте доступ к локальной сети в настройках конфиденциальности macOS.</p>'+
    btn(demo?'real':'demo',demo?'Выйти из демо':'Попробовать без ресивера','secondary'),'config')
}
function zones(){
  show('Зоны прослушивания',zoneNames.map((name,i)=>row('z:'+i,name,i?'speaker':'house',state.zones[i].power===null?'—':state.zones[i].power?(valueOf(state.zones[i].volume)+' дБ'):'Выкл.',zone===i)).join('')+'<p>Питание и громкость меняются только в выбранной зоне. Для зон 2 и 3 нужны подключённые к ним колонки.</p>','zones')
}
function airplay(){
  show('Боковые кнопки iPhone','<p>Кнопки «+» и «−» на корпусе iPhone управляют громкостью аудио, которое телефон передаёт на Denon через AirPlay.</p><p><b>1.</b> Подключите iPhone и Denon к одной сети. Убавьте громкость на телефоне перед началом воспроизведения.</p><p><b>2.</b> Включите музыку на iPhone. Откройте Пункт управления, нажмите значок AirPlay в плеере и выберите <b>Denon AVR-X5200W</b>.</p><p><b>3.</b> Нажмите боковые кнопки громкости. Веб-пульт и Mac для этого не нужны.</p><p>Safari не может привязать эти кнопки к конкретной зоне или входу ТВ. Для отдельной зоны используйте «+» и «−» на экране пульта.</p>','airplay')
}
const buttons=airplay
async function phone(renew=false){
  pairUntil=0
  if(pages)return bridge()
  if(!state.local)return show('Пульт на телефоне','<p>Для быстрого доступа откройте эту страницу в Safari, нажмите «Поделиться» и выберите «На экран Домой». Если появится запрос на код, получите его в разделе «На телефон» на Mac.</p><p>Для работы веб-пульта оставьте Mac включённым, а окно пульта в Терминале открытым.</p>'+row('buttons','Кнопки iPhone','smartphone'),'phone')
  show('На телефон','<p>Создаём код…</p>','phone')
  try{
    const pair=await api('pair',{renew:renew===true})
    pairUntil=pair.until
    if(pop!=='phone')return
    box.innerHTML='<p>Подключите телефон к тому же Wi-Fi и наведите камеру на QR-код.</p><div class="pair">'+pair.svg+'</div><p class="hint">Или откройте <b>'+esc(pair.url)+'</b><br>и введите одноразовый код</p><div class="pin">'+esc(pair.pin)+'</div><p class="hint">Код действует 3 минуты для одного устройства. Оставьте Mac включённым и не закрывайте Терминал.</p>'+row('renew','Обновить код','refresh-cw')+row('buttons','Кнопки iPhone','smartphone')
  }catch(e){if(pop==='phone')box.innerHTML='<p class="warn">'+esc(e.message)+'</p>'+btn('phone','Повторить')}
}
function lock(error=''){
  show('Пульт Denon','<p>На Mac нажмите «На телефон» и введите здесь шестизначный код или отсканируйте QR-код камерой.</p><input aria-label="Код с Mac" id="pin" inputmode="numeric" placeholder="Код с Mac" maxlength="6" autocomplete="one-time-code"><p class="warn">'+esc(error)+'</p>'+btn('unlock','Подключить телефон'),'lock')
}
async function unlock(code){
  const seq=++latest
  try{
    await api('unlock',{code})
    state.locked=false; hide();await poll()
  }catch(e){if(latest>=seq){state.locked=true;lock(e.message)}}
}
function speakerMenu(){
  const levels=room().levels
  const lines=Object.keys(levels).map(c=>'<div class="step"><span>'+esc(channels[c]||c)+'</span><button aria-label="Тише '+esc(c)+'" data-key="channel:'+esc(c)+':-0.5">'+icon('minus')+'</button><output id="out'+esc(c)+'"></output><button aria-label="Громче '+esc(c)+'" data-key="channel:'+esc(c)+':0.5">'+icon('plus')+'</button></div>').join('')
  show('Уровни колонок',lines?'<p>Уровень каждого канала в дБ. Шаг регулировки — '+(zone?'1':'0,5')+' дБ.</p>'+lines:'<p>Ресивер пока не сообщил уровни каналов для этого входа. Убедитесь, что основная зона включена.</p>'+btn('speakers','Обновить'),'speakers')
  syncChannels()
}
function syncChannels(){
  for(const [ch,value] of Object.entries(room().levels)){
    const out=$('#out'+ch)
    if(!out)continue
    out.textContent=(value>0?'+':'')+nums(value)
    out.previousElementSibling.disabled=value<=-12
    out.nextElementSibling.disabled=value>=12
  }
}
function allInputs(){
  show('Источник звука',Object.entries(inputs).filter(([id])=>zone||id!=='SOURCE').map(([id,[label,ic]])=>row('in:'+id,label,ic,'',room().input===id)).join(''),'inputs')
}
function modeMenu(){show('Режим звука',Object.entries(zone?{ST:'Стерео',MONO:'Моно'}:modes).map(([v,n])=>row('mode:'+v,n,'audio-lines','',room().mode===v)).join('')+'<p>Доступные режимы зависят от сигнала и конфигурации колонок.</p>','modes')}
function sleepMenu(){
  show('Таймер сна','<p>Через выбранное время ресивер выключит эту зону.</p>'+[0,10,15,20,30,45,60,90,120].map(v=>row('sleep:'+v,v?v+' мин':'Выкл.','moon','',room().sleep===v)).join(''),'timer')
}
$('#phone').onclick=phone
$('#settings').onclick=settings
$('#connection').onclick=()=>pages?bridge():demo?settings():config()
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
  if(e.key==='Enter'&&e.target.id==='host')openBridge()
  if(e.key==='Enter'&&e.target.id==='ip')$('[data-key="connect"]').click()
  if(e.key==='Enter'&&e.target.id==='pin')$('[data-key="unlock"]').click()
}
document.addEventListener('click',async e=>{
 const key=e.target.closest('button[data-key]')?.dataset.key
 if(!key)return
 const [action,value,delta]=key.split(':')
 try {
   if(action==='bridge')return bridge()
   if(action==='openBridge')return openBridge()
   if(action==='renew')return phone(true)
   if(action==='phone')return phone()
   if(action==='buttons')return buttons()
   if(action==='airplay')return airplay()
   if(action==='config')return config()
   if(action==='zone')return zones()
   if(action==='demo'&&!waiting)return example()
   if(action==='speakers')return speakerMenu()
   if(action==='real'){demo=false;initial=true;zone=0;state={local:state.local,ip:state.ip,zones:blank()};hide();paint();return poll()}
   if(action==='revoke')return show('Отключить телефоны','<p>На всех телефонах потребуется заново ввести код с этого Mac. Звук на ресивере не изменится.</p>'+btn('confirm','Отключить'),'revoke')
   if(action==='confirm'){await api('revoke',{});hide();note('Доступ с телефонов отключён');return}
   if(action==='connect'){
     const data=await api('connect',{ip:$('#ip').value.trim()})
     latest++;demo=false;state=data;paint();return
   }
   if(action==='unlock')return unlock($('#pin').value.trim())
   if(action==='z'){if(waiting)return;initial=false;zone=Number(value);hide();paint();return}
   if(action==='channel')return act('level',room().levels[value]+Number(delta)*(zone?2:1),value)
   if(action==='in'&&value==='AIRPLAY'&&(!demo||room().input==='AIRPLAY'))return airplay()
   if(!good())return config()
   if(!room().power)return note('Сначала включите зону')
   if(action==='in'){hide();return act('input',value)}
   if(action==='mode'||action==='sleep'){hide();return act(action,action==='sleep'?Number(value):value)}
 }catch(e){note(e.message)}
})
function bridge(){
  let host=''
  try{host=localStorage.getItem('denon-local-host')||''}catch{}
  show('Подключить Denon','<p>Пульт управляет ресивером через компьютер в вашей домашней сети. Оставьте его включённым.</p>'+
    '<h3>На компьютере</h3><p><a class="link" href="https://github.com/AndrewwKovv/denon-remote/archive/refs/heads/main.zip">Скачайте проект</a>, распакуйте архив и откройте «Запустить пульт.command» на Mac. Потребуется <a class="link" href="https://nodejs.org/" target="_blank" rel="noopener noreferrer">Node.js</a> 20 или новее.</p>'+
    '<a class="primary launch" href="http://127.0.0.1:5210/" rel="noreferrer">Открыть пульт на этом Mac</a>'+
    '<h3>На телефоне</h3><p>Нажмите «На телефон» в пульте на Mac и отсканируйте QR-код. Или введите IP-адрес компьютера из того же окна. Телефон должен быть в той же сети Wi-Fi.</p>'+
    '<label for="host">IP-адрес компьютера</label><input id="host" autocomplete="off" placeholder="Адрес Mac в домашней сети" inputmode="decimal" value="'+esc(host)+'"><p class="warn" id="badHost">Введите локальный IPv4-адрес компьютера.</p>'+btn('openBridge','Перейти к пульту')+
    '<p class="hint">Адрес сохраняется только в этом браузере. <a class="link" href="https://github.com/AndrewwKovv/denon-remote#readme" target="_blank" rel="noopener noreferrer">Инструкция</a></p>','bridge')
}
function openBridge(){
  const raw=$('#host').value.trim().replace(/^http:\/\//i,'').replace(/(:5210)?\/?$/,'')
  const octets=raw.split('.')
  if(octets.length!==4 || !octets.every(s=>/^(0|[1-9]\d{0,2})$/.test(s)&&Number(s)<=255) || !/^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(raw)){
    $('#badHost').classList.add('open')
    return
  }
  try{localStorage.setItem('denon-local-host',raw)}catch{}
  location.assign('http://'+raw+':5210/')
}
if(pages){
  document.body.classList.add('pages')
  $('#phone span').textContent='Подключить'
  $('#phone').setAttribute('aria-label','Подключить')
  example()
}else{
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
},1600)
