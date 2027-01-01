// Variables used by Scriptable.
// icon-color: teal; icon-glyph: volume-up;
// DenonMixer2, AVR-X5200W. The mixer is bundled below. No code is downloaded at runtime.
const fileManager=FileManager.local()
const prefsPath=fileManager.joinPath(fileManager.documentsDirectory(),'DenonMixer-settings.json')
function privateAddress(s){
  return typeof s==='string'&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s)&&
    s.split('.').length===4&&s.split('.').every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&Number(n)<=255)
}
function validLimit(v){return typeof v==='number'&&v>0&&v<=98&&v*2%1===0}
let prefs={}
try{if(fileManager.fileExists(prefsPath))prefs=JSON.parse(fileManager.readString(prefsPath))||{}}catch{}
function saveSettings(value){
  if(!privateAddress(value.ip)||!validLimit(value.mainLimit))throw Error('Укажите локальный IPv4-адрес Denon и предел шкалы.')
  prefs={ip:value.ip,linked:value.linked===true,mainLimit:value.mainLimit}
  fileManager.writeString(prefsPath,JSON.stringify(prefs))
  return true
}
async function configure(){
  if(privateAddress(prefs.ip)&&validLimit(prefs.mainLimit))return true
  const p=args.queryParameters||{}
  const dialog=new Alert()
  dialog.title='Подключить Denon'
  dialog.message='Проверьте адрес ресивера в меню Сеть → Информация. Разрешите Scriptable доступ к локальной сети для управления по Wi-Fi.'
  dialog.addTextField('IP-адрес Denon',privateAddress(p.avr)?p.avr:'')
  dialog.addAction('Подключить')
  dialog.addCancelAction('Отмена')
  if(await dialog.presentAlert()<0)return false
  await pauseNative(400)
  return saveSettings({ip:dialog.textFieldValue(0).trim(),linked:false,mainLimit:validLimit(Number(p.max))?Number(p.max):98})
}
async function handleMessage(msg){
  if(msg.save)return saveSettings(msg.save)
  if(!privateAddress(prefs.ip))throw Error('Проверьте IP-адрес')
  let path
  if([0,1,2].includes(msg.read)){
    const z=['MainZone','Zone2','Zone3'][msg.read]
    path='/goform/form'+z+'_'+z+'XmlStatus.xml'
  }else if(typeof msg.command==='string'&&/^(?:(?:MV|Z2|Z3)\d\d5?|(?:ZM|Z2|Z3)(?:ON|OFF)|(?:Z2|Z3)?MU(?:ON|OFF)|(?:Z2|Z3)?SLP(?:OFF|\d{3})|(?:SI|Z2|Z3|MS)[A-Z0-9 .+\/-]{1,28}|NS9[ABCDE])$/.test(msg.command)){
    path='/goform/formiPhoneAppDirect.xml?'+encodeURIComponent(msg.command).replace(/%2F/g,'/')
  }else throw Error('Недоступная команда')
  const request=new Request('http://'+prefs.ip+path)
  request.timeoutInterval=3
  request.headers={'Cache-Control':'no-store, no-cache','Pragma':'no-cache','Accept':'*/*'}
  request.onRedirect=()=>null
  const result=await request.loadString()
  if(!request.response||request.response.statusCode!==200)throw Error('Проверьте связь с ресивером')
  return msg.command?true:result
}
__DIRECT_CORE__
__NATIVE_TABLE__

async function checkBeforeDisplay(task){
  let timer
  try{
    return await Promise.race([task,new Promise((_,reject)=>{
      timer=Timer.schedule(5000,false,()=>reject(Error('Круговой микшер не загрузился за 5 секунд.')))
    })])
  }finally{if(timer)timer.invalidate()}
}
async function openMixer(){
  const view=new WebView()
  const html=__MIXER_HTML__
  const settings={ip:prefs.ip,linked:prefs.linked===true,mainLimit:prefs.mainLimit}
  await checkBeforeDisplay(view.loadHTML(html.replace('__LOCAL_SETTINGS__',()=>JSON.stringify(settings))))
  const ready=await checkBeforeDisplay(view.evaluateJavaScript("window.denonReady===true && !!document.getElementById('amount') ? 'ready' : (window.denonError || 'Экран не инициализирован')",false))
  if(ready!=='ready')throw Error(String(ready||'Не удалось открыть круговой микшер'))
  // The self-contained document uses a CSP. Allow its internal navigation only.
  view.shouldAllowRequest=request=>/^about:blank(?:#.*)?$/.test(request.url||'')
  let closed=false
  const done=view.present(false).then(()=>{closed=true;return null})
  await pauseNative(200)
  try{
    while(!closed){
      const encoded=await Promise.race([done,view.evaluateJavaScript('window.denonNext(completion);void 0',true)])
      if(closed||!encoded)break
      const msg=JSON.parse(encoded)
      let reply
      try{reply={value:await handleMessage(msg.payload)}}catch(e){
        reply={error:msg.payload.save?e.message:'Denon не ответил. Проверьте Wi-Fi и разрешение локальной сети.'}
      }
      if(!closed)await view.evaluateJavaScript('window.denonReply('+JSON.stringify(msg.id)+','+JSON.stringify(reply)+');void 0')
    }
  }catch(e){
    if(!closed){
      try{await view.evaluateJavaScript("document.body.innerText='Закройте это окно, чтобы вернуться к пульту.';void 0")}catch{}
      try{await done}catch{}
      throw e
    }
  }
}
try{
  if(await configure()){
    let explanation=''
    while(await nativeMixer(explanation)){
      explanation=''
      await pauseNative(400)
      try{await openMixer()}catch(e){explanation='Круговой микшер · '+String(e.message||e)}
      await pauseNative(400)
    }
  }
}catch(e){
  const alert=new Alert()
  alert.title='DenonMixer2 · Ошибка запуска'
  alert.message=String(e.message||e)
  alert.addAction('Закрыть')
  await alert.presentAlert()
}
Script.complete()
