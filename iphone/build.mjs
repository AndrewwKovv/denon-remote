import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const file=name=>new URL(name,import.meta.url)
const read=name=>fs.readFileSync(file(name),'utf8')
function part(text,start,end){
  const first=text.indexOf(start),last=text.indexOf(end,first+1)
  if(first<0||last<=first)throw Error('Missing source section '+start)
  return text.slice(first,last)
}
export function build(){
  const rx=read('../receiver.mjs'),model=read('../docs/model.mjs')
  const core=[model,part(rx,'const has=','const isSource='),
    part(rx,'export function command','const queries='),
    part(rx,'const getText=','function zoneXml('),read('direct.mjs')].join('\n')
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')
  const app=read('../docs/app.mjs').replace(/^import .*$/m,'const {inputs,modes,playable,channels,zoneNames:fallbackNames,blank,toVolume,toPercent,activeZones,isLargeRise}=model')
    .replaceAll('./icons.svg#','#')
    .replace('paint()\nconst code=', 'paint()\nwindow.denonReady=true\nconst code=')
  const source=`(function(){
${read('bridge.js')}
${core}
window.denonDirect=directReceiver(phoneIO,phoneSettings,{visible:()=>!document.hidden})
const shared={inputs,modes,playable,channels,zoneNames,blank,toVolume,toPercent,activeZones,isLargeRise}
;(async function(model){
${app}
})(shared).catch(e=>{window.denonError=e.message;document.body.innerText='Пульт Denon · '+e.message})
})()`
  new Function(source)
  const css=read('../docs/style.css').replace(/^@font-face.*$/gm,'')
  const icons=read('../docs/icons.svg').replace('<svg ','<svg style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" ')
  const html=read('../docs/index.html')
    .replace(/^\s*<(?:link |script ).*$/gm,'')
    .replace('</head>',()=>`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>${css}</style></head>`)
    .replace('<body>',()=>'<body>'+icons)
    .replace('</body>',()=>'<script>'+source.replace(/<\/script/gi,'<\\/script')+'</script></body>')
  if(html.match(/<script\s+src=|<link\s|\.\/icons\.svg|\bimport .+ from /))throw Error('Unbundled resources')
  if(!source.includes('window.denonReady=true'))throw Error('Missing ready signal')
  const script=read('native.js')
    .replace('__DIRECT_CORE__',()=>core)
    .replace('__NATIVE_TABLE__',()=>read('table.js'))
    .replace('__MIXER_HTML__',()=>JSON.stringify(html))
  new Function('return (async()=>{'+script+'})()')
  return {html,script,pack:{name:'DenonMixer2',icon:{color:'teal',glyph:'volume-up'},always_run_in_app:true,script,share_sheet_inputs:[]}}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  fs.writeFileSync(file('../docs/DenonMixer2.scriptable'),JSON.stringify(build().pack))
}
