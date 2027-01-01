// The first screen is an iOS table. No HTML, WebView or receiver response is
// required to open it. Only explicit taps can switch to the circular dial.
const pauseNative=ms=>new Promise(resolve=>Timer.schedule(ms,false,()=>resolve()))
async function nativeMixer(initialNote=''){
  const table=new UITable()
  table.showSeparators=true
  let alive=true,openDial=false,timer=null,reading=false,editing=false,notice=initialNote
  let snap={zones:blank(),zoneNames:[],linked:prefs.linked,online:false}
  let fetched=false,signature='',pending=null
  const api=directReceiver(handleMessage,prefs,{wait:pauseNative,visible:()=>alive})
  const name=i=>snap.zoneNames[i]||zoneNames[i]
  const percent=i=>toPercent(snap.zones[i],i)
  const label=i=>snap.zones[i].power===null?'Нет данных':!snap.zones[i].power?'Выкл.':percent(i)==null?'—':percent(i)+'%'
  const rows=[]
  const makeRow=height=>{
    const row=new UITableRow()
    row.height=height
    row.dismissOnSelect=false
    rows.push(row)
    return row
  }
  function button(row,title,weight,callback){
    const c=row.addButton(title)
    c.widthWeight=weight
    c.dismissOnTap=false
    c.onTap=()=>perform(callback)
  }
  function textCell(row,title,subtitle,weight=60){
    const c=row.addText(title,subtitle)
    c.widthWeight=weight
    return c
  }
  function paint(initial=false){
    if(!alive)return
    const status=editing?'Проверяем…':!fetched?'Соединение…':snap.online?'В сети':'Нет ответа'
    const next=JSON.stringify([snap,notice,status,prefs.ip])
    if(!initial&&signature===next)return
    signature=next
    rows.length=0
    const head=makeRow(65)
    const title=textCell(head,'Denon  ·  '+status,'AVR-X5200W  ·  '+prefs.ip,72)
    title.titleColor=new Color(snap.online?'14947D':'808A97')
    button(head,'Адрес',28,editAddress)
    const warning=notice||snap.error||snap.deliveryError
    if(warning){
      const row=makeRow(86)
      textCell(row,'Проверка соединения',String(warning).slice(0,120))
    }
    const group=makeRow(63)
    textCell(group,'Все зоны',snap.linked?'Общая громкость и звук':'Регулировка по отдельности',68)
    if(snap.online)button(group,snap.linked?'Разделить':'Связать',32,()=>send('link',!snap.linked,0))
    for(const i of [0,1,2]){
      const r=snap.zones[i]
      const row=makeRow(62)
      const input=r.src==='AIRPLAY'?'AirPlay':inputs[r.input]?.[0]||r.input||''
      const subtitle=!fetched?'Ожидаем Denon':r.power?[input,r.mute?'Без звука':''].filter(Boolean).join(' · '):label(i)
      textCell(row,name(i),subtitle,42)
      if(r.power&&percent(i)!=null){
        for(const [text,change,weight] of [['−',-1,15],[label(i),0,28],['+',1,15]]){
          const c=row.addButton(text)
          c.widthWeight=weight
          c.dismissOnTap=false
          c.onTap=()=>change?adjust(i,change):perform(()=>setLevel(i))
        }
      }else if(r.power===false){
        button(row,'Включить',36,()=>send('power',true,i))
      }
      if(r.power){
        const actions=makeRow(45)
        if(r.mute!=null)button(actions,r.mute?'Со звуком':'Без звука',37,()=>send('mute',!r.mute,i))
        button(actions,'Вход',26,()=>source(i))
        button(actions,'Выключить',37,()=>send('power',false,i))
      }
    }
    const refresh=makeRow(52)
    button(refresh,'Обновить',40,async()=>{snap=await api('state');fetched=true})
    if(snap.online)button(refresh,'Плеер и режимы',60,player)
    const full=makeRow(64)
    textCell(full,'Круговой микшер  ›','Открыть подробный пульт')
    full.dismissOnSelect=true
    full.onSelect=()=>{openDial=true}
    textCell(makeRow(62),'DenonMixer2','Нажмите на процент, чтобы задать уровень.')
    table.removeAllRows()
    rows.forEach(row=>table.addRow(row))
    if(!initial)table.reload()
  }
  async function send(action,value,zone,confirmed=false){
    if(!alive)return
    snap=await api('action',{action,value,zone,linked:snap.linked,confirmed})
    fetched=true
  }
  async function level(i,value){
    const targets=activeZones(snap.zones,i,snap.linked)
    if(!targets.includes(i))return
    const confirm=value===100||isLargeRise(snap.zones,targets,value)
    if(confirm){
      const alert=new Alert()
      alert.title='Увеличить громкость?'
      alert.message=targets.map(j=>name(j)+'   '+label(j)+' → '+value+'%').join('\n')
      alert.addAction('Установить '+value+'%')
      alert.addCancelAction('Отмена')
      if(await alert.presentAlert()!==0)return
    }
    await send('percent',value,i,confirm)
  }
  async function setLevel(i){
    const alert=new Alert()
    alert.title=snap.linked?'Все включённые зоны':name(i)
    alert.message='Громкость от 0 до 100%'
    alert.addTextField('Процент',String(percent(i)))
    alert.addAction('Применить')
    alert.addCancelAction('Отмена')
    if(await alert.presentAlert()!==0)return
    const number=alert.textFieldValue(0).trim()
    if(!/^\d{1,3}$/.test(number)||Number(number)>100)throw Error('Введите целое число от 0 до 100')
    await level(i,Number(number))
  }
  function adjust(i,delta){
    if(!alive||!snap.zones[i].power||percent(i)==null)return
    if(editing){
      if(pending&&pending.i===i)pending.delta=Math.max(-8,Math.min(8,pending.delta+delta))
      return
    }
    pending={i,delta:0}
    return perform(async()=>{
      let diff=delta
      while(alive&&diff&&pending&&snap.zones[i].power){
        await level(i,Math.max(0,Math.min(100,percent(i)+diff)))
        diff=pending.delta
        pending.delta=0
      }
    })
  }
  async function options(title,items){
    const menu=new Alert()
    menu.title=title
    items.forEach(item=>menu.addAction(item[1]))
    menu.addCancelAction('Отмена')
    return items[await menu.presentSheet()]?.[0]
  }
  async function source(i){
    const next=await options(name(i),Object.entries(inputs).filter(([id])=>id!=='AIRPLAY'&&(i||id!=='SOURCE')).map(([id,[label]])=>[id,id==='SOURCE'?'Как в зоне '+name(0):label]))
    if(next)await send('input',next,i)
  }
  async function player(){
    const available=snap.zones.map((r,i)=>[i,name(i)]).filter(([i])=>snap.zones[i].power)
    if(!available.length)throw Error('Сначала включите зону')
    const i=available.length===1?available[0][0]:await options('Зона',available)
    if(i===undefined)return
    const items=[['mode','Режим звука'],['sleep','Таймер сна']]
    if(playable.includes(snap.zones[i].input))items.unshift(['play','Воспроизвести'],['pause','Пауза'],['prev','Назад'],['next','Далее'])
    const action=await options(name(i),items)
    if(action==='mode'){
      const mode=await options('Режим',Object.entries(i?{ST:'Стерео',MONO:'Моно'}:modes))
      if(mode)await send('mode',mode,i)
    }else if(action==='sleep'){
      const t=await options('Таймер сна',[0,10,20,30,45,60,90,120].map(v=>[v,v?v+' мин':'Выкл.']))
      if(t!==undefined)await send('sleep',t,i)
    }else if(action)await send('media',action,i)
  }
  async function editAddress(){
    const dialog=new Alert()
    dialog.title='Подключение'
    dialog.message='Адрес Denon и верхняя граница основной зоны. После сохранения зоны регулируются отдельно.'
    dialog.addTextField('IP-адрес',prefs.ip)
    dialog.addTextField('Предел шкалы',String(prefs.mainLimit))
    dialog.addAction('Сохранить')
    dialog.addCancelAction('Отмена')
    if(await dialog.presentAlert()!==0)return
    const ip=dialog.textFieldValue(0).trim(),mainLimit=Number(dialog.textFieldValue(1).replace(',','.'))
    if(!privateAddress(ip)||!validLimit(mainLimit))throw Error('Проверьте локальный адрес Denon и предел от 0,5 до 98.')
    snap=await api('connect',{ip,mainLimit});fetched=true
  }
  async function perform(fn){
    if(!alive||editing)return
    editing=true;notice=''
    const indicator=Timer.schedule(500,false,()=>{if(editing)paint()})
    try{await fn()}catch(e){notice=String(e.message||e)}
    finally{indicator.invalidate();editing=false;pending=null;paint()}
  }
  async function refresh(){
    if(!alive||reading||editing)return
    reading=true
    try{
      const data=await api('state')
      if(alive&&!editing){snap=data;fetched=true;paint()}
    }catch(e){notice=String(e.message||e);paint()}
    finally{reading=false}
  }
  paint(true)
  try{
    const done=table.present(false)
    timer=Timer.schedule(2400,true,refresh)
    const startup=Timer.schedule(250,false,refresh)
    try{await done}finally{startup.invalidate()}
  }finally{alive=false;if(timer)timer.invalidate()}
  return openDial
}
