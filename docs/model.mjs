export const inputs = {
  TV:['ТВ','tv'], NET:['Сеть','globe'], BT:['Bluetooth','bluetooth'],
  MPLAY:['Медиаплеер','monitor-play'], TUNER:['Радио','radio'], GAME:['Игры','gamepad-2'],
  'USB/IPOD':['USB / iPod','usb'], SERVER:['Медиасервер','hard-drive'], IRADIO:['Интернет-радио','radio-tower'],
  CD:['CD','disc-3'], BD:['Blu-ray','disc'], DVD:['DVD','disc-2'], 'SAT/CBL':['Спутник / ТВ','satellite-dish'],
  PHONO:['Винил','disc-3'], AUX1:['AUX 1','cable'], AUX2:['AUX 2','cable'], FAVORITES:['Избранное','star'],
  SOURCE:['Как в основной зоне','copy'], AIRPLAY:['AirPlay','airplay']
}
export const modes = {STEREO:'Стерео',AUTO:'Авто',DIRECT:'Direct','PURE DIRECT':'Pure Direct','MCH STEREO':'Многоканальное стерео','JAZZ CLUB':'Джаз-клуб','ROCK ARENA':'Рок-арена','CLASSIC CONCERT':'Классический концерт','VIRTUAL':'Виртуальный звук','VIDEO GAME':'Видеоигра','MONO MOVIE':'Монофильм'}
export const transport = {prev:'NS9E',play:'NS9A',pause:'NS9B',next:'NS9D',stop:'NS9C'}
export const playable = ['NET','USB/IPOD','BT','SERVER','FAVORITES','IRADIO','AIRPLAY','IPD','USB','SPOTIFY']
export const channels = {FL:'Передняя левая',FR:'Передняя правая',C:'Центральная',SW:'Сабвуфер',SW2:'Второй сабвуфер',SL:'Боковая левая',SR:'Боковая правая',SBL:'Тыловая левая',SBR:'Тыловая правая',SB:'Тыловая',FHL:'Верхняя передняя левая',FHR:'Верхняя передняя правая',TFL:'Потолочная передняя левая',TFR:'Потолочная передняя правая',TML:'Потолочная средняя левая',TMR:'Потолочная средняя правая',TRL:'Потолочная задняя левая',TRR:'Потолочная задняя правая',RHL:'Верхняя задняя левая',RHR:'Верхняя задняя правая',FWL:'Передняя широкая левая',FWR:'Передняя широкая правая'}
export const zoneNames = ['Основная зона','Зона 2','Зона 3']
export function blank() {
  return zoneNames.map(()=>({power:null,volume:null,maxVolume:null,mute:null,input:null,mode:null,sleep:null,levels:{}}))
}
// Denon absolute scale. A receiver can report a lower maximum for each zone.
export const cap = 98
export function maximum(r){return Math.max(r.volume||0,r.maxVolume||cap)}
export function toVolume(percent,r,zone){
  const step = zone?1:2
  if(percent<=0)return 0
  if(percent>=100)return maximum(r)
  return Math.min(maximum(r),Math.round(percent*maximum(r)*step/100)/step)
}
export function toPercent(r,zone){
  if(r.volume==null)return null
  if(!r.volume)return 0
  if(r.volume>=maximum(r))return 100
  if(Number.isInteger(r.percent)&&toVolume(r.percent,r,zone)===r.volume)return r.percent
  return Math.min(99,Math.max(1,Math.round(100*r.volume/maximum(r))))
}
export function activeZones(zones,zone,linked){
  return [0,1,2].filter(i=>(linked||zone===i)&&zones[i].power&&zones[i].volume!=null)
}
export function isLargeRise(zones,targets,pct){
  return targets.some(i=>toVolume(pct,zones[i],i)-zones[i].volume>10)
}
