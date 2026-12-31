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
try{
  if(localStorage.getItem(key)==='1'){
    $('#instructions').open=false
    $('#hint').textContent='Откроется DenonMixer в Scriptable. Подключитесь к домашнему Wi-Fi.'
  }
}catch{}
$('#run').onclick=()=>{try{localStorage.setItem(key,'1')}catch{}}
$('#mac').onclick=()=>{try{localStorage.removeItem(key)}catch{}}
let script=''
async function preload(){
  try{
    const response=await fetch('./DenonMixer.scriptable',{cache:'no-store'})
    if(!response.ok)throw Error()
    const file=await response.json()
    if(file.name!=='DenonMixer'||!file.script)throw Error()
    script=file.script
    $('#copy').disabled=false
  }catch{$('#message').textContent='Не удалось загрузить файл. Обновите страницу.'}
}
preload()
$('#copy').onclick=async()=>{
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
