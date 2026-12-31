import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import {randomBytes,randomInt} from 'node:crypto'
import {isIPv4} from 'node:net'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import qrcode from './vendor/qrcode.mjs'
import {Receiver} from './receiver.mjs'

const root=fileURLToPath(new URL('./docs/',import.meta.url))
const port=Number(process.env.PORT||5213)
const localURL='http://127.0.0.1:'+port
const privateIP=ip=>typeof ip==='string'&&isIPv4(ip)&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
const homeWifi=process.argv.includes('--home-wifi')&&process.env.LOCAL_ONLY!=='1'
const localName='denon-mixer.local'
function interfaces(){
  return Object.entries(os.networkInterfaces())
    .filter(([name])=>/^(en\d+|eth\d+|wlan\d+|wl\w+|eno\d+|enp\w+)$/.test(name))
    .flatMap(([,rows])=>rows.filter(r=>!r.internal&&privateIP(r.address)&&r.netmask))
}
const lan=()=>interfaces().map(r=>r.address)
const ipv4Int=ip=>ip.split('.').reduce((n,part)=>(n<<8)|Number(part),0)
function onSubnet(row,addr){
  return privateIP(addr)&&((ipv4Int(row.address)^ipv4Int(addr))&ipv4Int(row.netmask))===0
}
function homeInterface(){
  return interfaces().find(r=>onSubnet(r,profile.ip))
}
function homeClient(req){
  if(!homeWifi)return false
  const home=homeInterface()
  return !!home&&home.address===req.socket.localAddress&&onSubnet(home,req.socket.remoteAddress)
}
// Publish a private Bonjour name instead of embedding any household address on Pages.
let registration=null,advertised=''
function announce(){
  if(process.platform!=='darwin'||process.env.LOCAL_ONLY==='1'||!server.listening)return
  const addr=homeInterface()?.address||(!homeWifi?lan()[0]:'')
  if(registration&&advertised===addr)return
  registration?.kill()
  if(!addr)return
  advertised=addr
  const child=registration=spawn('/usr/bin/dns-sd',['-P','Denon Mixer','_http._tcp','local.',String(port),localName+'.',addr],{stdio:'ignore'})
  const done=()=>{if(child===registration){registration=null;advertised=''}}
  child.once('error',done)
  child.once('exit',done)
}
process.on('exit',()=>registration?.kill())
for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,()=>process.exit(0))
const cache=path.join(os.tmpdir(),'denon-x5200w-'+(process.getuid?.()||'local')+'-'+port)
fs.mkdirSync(cache,{recursive:true,mode:0o700})
const config=path.join(cache,'profile.json')
const token=()=>randomBytes(24).toString('base64url')
let profile={}
try {profile=JSON.parse(fs.readFileSync(config))}catch{}
if(!privateIP(profile.ip)) profile.ip=''
if(!profile.key) profile.key=token()
function save(){fs.writeFileSync(config,JSON.stringify(profile),{mode:0o600})}
save()
const testing=process.env.MOCK_PORT && process.env.LOCAL_ONLY==='1'
function create(){
  const r=testing?new Receiver('127.0.0.1',Number(process.env.MOCK_PORT)):new Receiver(profile.ip)
  r.link(!testing && profile.linked!==false)
  return r
}
let receiver=create(), pair=null, misses=[]
let session=token()
const actions=new Map()
async function execute(body){
  const current=await receiver.run(body)
  if(body.action==='link'&&!testing){profile.linked=current.linked;save()}
  return current
}
function once(body){
  if(!body?.id)return execute(body)
  if(body.session!==session||!/^[a-f0-9]{32}$/.test(body.id))throw Error('Соединение с пультом изменилось')
  const now=Date.now()
  for(const [key,a] of actions)if(now-a.start>30000)actions.delete(key)
  const same=actions.get(body.id)
  if(same){
    if(same.data!==JSON.stringify(body))throw Error('Другая команда с таким номером')
    return same.task.then(()=>receiver.state())
  }
  if(actions.size>=512)throw Error('Слишком много команд')
  const task=execute(body)
  actions.set(body.id,{task,data:JSON.stringify(body),start:now})
  return task
}
function pairData(){
  const url=lan().map(ip=>'http://'+ip+':'+port)[0]
  if(!url) throw Error('Подключите Mac к домашней сети Wi-Fi.')
  if(!pair||pair.until<Date.now()||pair.url!==url){
    const pin=String(randomInt(100000,1000000))
    const code=token()
    const qr=qrcode(0,'M')
    qr.addData(url+'/#pair='+code)
    qr.make()
    const n=qr.getModuleCount()
    let d=''
    for(let i=0;i<n;i++) for(let j=0;j<n;j++) if(qr.isDark(i,j)) d+='M'+(j+4)+' '+(i+4)+'h1v1h-1z'
    pair={url,pin,code,until:Date.now()+180000,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+d+'"/></svg>'}
    misses=[]
  }
  const {pin,until,svg}=pair
  return {pin,until,svg,url}
}

const allowed=['index.html','app.mjs','style.css','model.mjs','icons.svg','icon.svg','apple.png','manifest.webmanifest','manrope-cyrillic-wght-normal.woff2','manrope-latin-wght-normal.woff2']
const mime={html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2',webmanifest:'application/manifest+json'}
async function handle(req,res){
  const host=req.headers.host, rootClient=req.socket.remoteAddress==='127.0.0.1'
  const local=rootClient&&(host==='127.0.0.1:'+port||host==='localhost:'+port)
  const url=req.url.split('?')[0]
  const reply=(data,code=200,type='application/json; charset=utf-8')=>{
    res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"})
    res.end(Buffer.isBuffer(data)?data:JSON.stringify(data))
  }
  const fail=(error,status=400)=>reply({error},status)
  const alias=host===localName+':'+port
  const home=homeClient(req)
  if(!local && (!(alias||lan().some(ip=>host===ip+':'+port))||!privateIP(req.socket.remoteAddress))) return fail('Только для домашней сети',403)
  if(req.headers.origin&&req.headers.origin!=='http://'+host) return fail('Другой сайт',403)
  const name=url==='/'?'index.html':url.slice(1)
  if(req.method==='GET' && allowed.includes(name)){
    const file=path.join(root,name)
    if(!fs.existsSync(file)) return fail('Нет файла',404)
    return reply(fs.readFileSync(file),200,mime[name.split('.').pop()])
  }
  if(!url.startsWith('/api/')) return fail('Нет страницы',404)
  const auth=local||home||(req.headers.cookie||'').split(/;\s*/).includes('denon='+profile.key)
  const view=current=>({local,...current,reliable:true,session,homeAccess:local?homeWifi:home,homeURL:local&&homeInterface()?'http://'+homeInterface().address+':'+port+'/':undefined,pairUntil:local?(pair?.until||0):undefined})
  if(req.method==='GET'&&url==='/api/state') return reply(auth?view(receiver.state()):{locked:true})
  if(req.method!=='POST'||req.headers['content-type']!=='application/json'||req.headers['x-remote']!=='1') return fail('Недопустимый запрос',403)
  let data=''
  for await (const chunk of req){data+=chunk;if(data.length>1500)return fail('Слишком много данных',413)}
  let body
  try {body=JSON.parse(data)} catch {return fail('Некорректный запрос')}
  if(url==='/api/unlock'){
    misses=misses.filter(t=>t>Date.now()-60000)
    if(misses.length>=6) return fail('Повторите через минуту',429)
    if(!pair||Date.now()>pair.until||![pair.pin,pair.code].includes(body?.code)){
      misses.push(Date.now())
      return fail('Код неверный или устарел. Откройте «На телефон» на Mac ещё раз.',403)
    }
    res.setHeader('Set-Cookie','denon='+profile.key+'; Max-Age=2592000; Path=/; HttpOnly; SameSite=Strict')
    pair=null
    return reply({ok:true})
  }
  if(!auth) return fail('Нужен код с Mac',401)
  if(url==='/api/action'){
    try {
      const current=await once(body)
      return reply(view(current))
    } catch(e){return fail(e.message)}
  }
  if(!local) return fail('Откройте настройки на Mac',403)
  if(url==='/api/pair'){ if(body?.renew)pair=null;return reply(pairData()) }
  if(url==='/api/revoke'){profile.key=token();save();pair=null;return reply({ok:true})}
  if(url==='/api/connect'){
    if(!privateIP(body?.ip))return fail('Введите локальный IPv4-адрес Denon')
    profile.ip=body.ip
    save()
    receiver.close()
    session=token();actions.clear()
    receiver=create()
    announce()
    return reply(view(receiver.state()))
  }
  return fail('Нет команды',404)
}
const server=http.createServer((req,res)=>handle(req,res).catch(e=>{
  if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'})
  res.end(JSON.stringify({error:e.message}))
}))
function openBrowser(){
  if(process.argv.includes('--open')&&process.platform==='darwin') spawn('/usr/bin/open',[localURL],{stdio:'ignore'}).unref()
}
server.on('error',e=>{
  if(e.code==='EADDRINUSE') {
    console.error('Порт '+port+' уже занят. Проверьте, открыт ли пульт.')
    http.get(localURL+'/api/state',r=>{
      if(r.statusCode===200&&r.headers['content-type']?.startsWith('application/json'))openBrowser()
      r.resume()
    }).on('error',()=>{})
  } else console.error(e.message)
})
server.listen(port,process.env.LOCAL_ONLY==='1'?'127.0.0.1':'0.0.0.0',()=>{
  announce()
  setInterval(announce,15000).unref()
  console.log('Пульт Denon на Mac  '+localURL+'\nДля iPhone нажмите «На телефон» в пульте.\nОставьте это окно открытым. Для остановки нажмите Control + C.')
  openBrowser()
})
