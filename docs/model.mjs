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
  return zoneNames.map(()=>({power:null,volume:null,mute:null,input:null,mode:null,sleep:null,levels:{}}))
}
export const cap = 70
