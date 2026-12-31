const $=s=>document.querySelector(s)
const hash=new URLSearchParams(location.hash.slice(1))
const address=hash.get('avr')||''
const params=new URLSearchParams()
if(/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address)&&address.split('.').length===4&&address.split('.').every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&Number(n)<=255)){
  params.set('avr',address)
  $('#ip').textContent=address
}
const limit=Number(hash.get('max'))
if(limit>0&&limit<=98&&limit*2%1===0)params.set('max',limit)
if(params.toString())$('#run').href='scriptable:///run/DenonMixer?'+params
$('#lines').innerHTML=Array.from({length:36},(_,i)=>{
  let d=''
  for(let x=0;x<=400;x+=3){
    const y=55+(31+13*Math.cos(x/37))*Math.sin(x/32+i/32)+.44*(i-18)
    d+=(x?'L':'M')+x+' '+y.toFixed(1)
  }
  return '<path opacity="'+(.08+.27*Math.sin(i/36*Math.PI))+'" d="'+d+'"/>'
}).join('')
const key='denon-prefer-phone'
const connect=$('#connect'),run=$('#run'),hint=$('#hint')
let script='',upload=null,sharing=false,phase='first'
const downloadHint='Откройте DenonMixer в загрузках Safari. Нажмите «Поделиться», выберите Scriptable и подтвердите добавление.'
const shareHint='В меню «Поделиться» выберите Scriptable и подтвердите добавление DenonMixer.'
function show(step,message){
  phase=step
  const first=step==='first'
  connect.className=(first?'primary':'minor')+' launch'
  run.className=(first?'minor':'primary')+' launch'
  connect.querySelector('span').textContent=first?'Подключить микшер':'Подключить заново'
  run.querySelector('span').textContent=first?'Уже добавили? Запустить микшер':'Запустить микшер'
  hint.textContent=message||(first?(upload?shareHint:'Для первого подключения понадобится файл DenonMixer.scriptable.'):'Откроется DenonMixer в Scriptable. Подключитесь к домашнему Wi-Fi.')
  if(step==='launch')$('#instructions').open=false
  try{
    if(step==='shared'||step==='download')sessionStorage.setItem('denon-transfer',step)
    else sessionStorage.removeItem('denon-transfer')
  }catch{}
}
function selectMode(value){try{localStorage.setItem(key,value)}catch{}}
let transfer='',preferred=false
try{
  preferred=localStorage.getItem(key)==='1'
  transfer=sessionStorage.getItem('denon-transfer')
}catch{}
if(transfer==='download')show('download',downloadHint)
else if(transfer==='shared')show('shared','После добавления DenonMixer в Scriptable нажмите «Запустить микшер».')
else show(preferred?'launch':'first')

run.onclick=()=>{selectMode('1');show('launch')}
$('#mac').onclick=()=>selectMode('mac')
$('#manualDownload').onclick=()=>show('download',downloadHint)
async function preload(){
  try{
    const response=await fetch('./DenonMixer.scriptable',{cache:'no-store'})
    if(!response.ok)throw Error()
    const bytes=await response.arrayBuffer()
    const file=JSON.parse(new TextDecoder().decode(bytes))
    if(file.name!=='DenonMixer'||typeof file.script!=='string'||!file.script)throw Error()
    script=file.script
    $('#copy').disabled=false
    // Keep the receiver address out of the shared file. Only the launch link uses it.
    if(navigator.share&&navigator.canShare&&typeof File!=='undefined'){
      const pack=new File([bytes],'DenonMixer.scriptable',{type:'application/octet-stream'})
      const data={files:[pack]}
      try{if(navigator.canShare(data))upload=data}catch{}
    }
    if(upload){
      $('#method').textContent='Нажмите «Подключить микшер». В меню «Поделиться» выберите Scriptable. Если его нет в списке, скачайте файл отдельно.'
      if(phase==='first')show('first')
    }
  }catch{
    $('#message').textContent='Не удалось загрузить код. Проверьте интернет или скачайте файл отдельно.'
  }
}
preload()
connect.onclick=async event=>{
  if(sharing){event.preventDefault();return}
  // Keep the regular download link usable before preload completes or if sharing isn't available.
  if(!upload){show('download',downloadHint);return}
  event.preventDefault()
  sharing=true
  connect.setAttribute('aria-disabled','true')
  hint.textContent=shareHint
  try{
    await navigator.share(upload)
    // The share sheet cannot tell us whether the user actually installed the script.
    show('shared','После добавления DenonMixer в Scriptable нажмите «Запустить микшер».')
  }catch(e){
    if(e.name==='AbortError')show('first','Передачу отменили. Можно подключить микшер ещё раз.')
    else{
      upload=null
      show('first','Не удалось передать файл. Нажмите «Подключить микшер» ещё раз, чтобы скачать его.')
      $('#method').textContent=downloadHint
    }
  }finally{sharing=false;connect.removeAttribute('aria-disabled')}
}
$('#copy').onclick=async()=>{
  $('#newScript').hidden=false
  try{
    await navigator.clipboard.writeText(script)
    $('#message').textContent='Код скопирован. Вставьте его в новый скрипт DenonMixer.'
  }catch{
    $('#code').hidden=false
    $('#code').value=script
    $('#code').select()
    $('#message').textContent='Скопируйте весь выделенный текст.'
  }
}
