import {saveLocal,loadLocal} from './storage.mjs'
const $=s=>document.querySelector(s), canvas=$('#arena'), ctx=canvas.getContext('2d'), dialog=$('dialog')
const modes=['classic','mobile','threes','sprint']
const sprintMode=modes.indexOf('sprint')
const audioReady=prepareAudio()
const [styles, savedState, wasm] = await Promise.all([
 fetch('./themes.json?v=windows-cursor').then(response=>response.json()),
 loadLocal('aqua').catch(()=>null),
 WebAssembly.compileStreaming(fetch('./game.wasm?v=score-replay'))
])
let state=savedState || {mode:1,best:[0,0,0],style:0,sound:true}
state.best[sprintMode]??=0
state.bestRuns??=[]
state.styleIntroDone??=Boolean(savedState)
let drag,game,ended=false,w,score=0,frame=0
function save(){if(replay)return Promise.resolve();return saveLocal({...state,frame},'aqua').catch(()=>console.warn('无法写入本地存档'))}
import {prepareAudio,unlock,resumeAudio,play,stop,mute,setAlarm} from './audio.mjs?v=ios-playback'
let palette,hover=0,steps=0,scorePlaying=false,camera=[1,0,0,0]
let tutorial=!state.styleIntroDone&&!state.moves?.length
mute(!state.sound)
function sound(...args){if(state.sound)play(...args)}
function menuSound(name,pitch=1,gain=1,pan=0){
 if(state.sound)play(name,pitch,gain,pan,10**(-3/20))
}
function luminance(color){
 const channels=color.slice(1).match(/../g).map(channel=>parseInt(channel,16)/255)
 const weights=[.2126,.7152,.0722]
 return channels.reduce((sum,channel,index)=>{
  const linear=channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4
  return sum+weights[index]*linear
 },0)
}
function titleInk(background,...candidates){
 const base=luminance(background)+.05
 for(const candidate of [...candidates,'#ffffff','#000000']){
  const target=luminance(candidate)+.05
  if(Math.max(base,target)/Math.min(base,target)>=4.5)return candidate
 }
}

function theme(){
 palette=styles[state.style].colors
 const style=document.documentElement.style
 document.documentElement.dataset.cursor=styles[state.style].blackCursor?'black':'white'
 palette.forEach((color,index)=>style.setProperty('--c'+index,color))
 $('meta[name=theme-color]').content=palette[2]
 style.setProperty('--brand-ink',titleInk(palette[2],palette[13],palette[8],palette[9]))
 style.setProperty('--brand-hover-ink',titleInk(palette[2],palette[14],palette[9]))
 style.setProperty('--loading-title-ink',titleInk(palette[2],palette[9],palette[8]))
 const accent=palette[15]
 const startColor='#'+[0,1,2].map(channel=>{
  const offset=1+2*channel
  const component=color=>parseInt(color.slice(offset,offset+2),16)
  return Math.round(.38*component(accent)+.62*component(palette[1])).toString(16).padStart(2,'0')
 }).join('')
 style.setProperty('--replay-hover-ink',titleInk(palette[12],palette[9],palette[8]))
 style.setProperty('--replay-ink',titleInk(palette[1],palette[9]))
 style.setProperty('--start-fill',startColor)
 style.setProperty('--start-ink',titleInk(startColor,palette[0],palette[9]))
 style.setProperty('--start-glow',startColor+'55')
 style.setProperty('--start-glow-soft',startColor+'28')
 const backColor='#'+palette[11].slice(1).match(/../g).map(hex=>Math.round(parseInt(hex,16)*.76).toString(16).padStart(2,'0')).join('')
 style.setProperty('--back-fill',backColor)
 style.setProperty('--back-ink',titleInk(backColor,palette[9],palette[8]))
 style.setProperty('--menu-title-ink',titleInk(palette[0],palette[8],palette[9]))
}
theme()
let sceneReady=false
Promise.allSettled([document.fonts.load('15px score'),document.fonts.load('20px menu')]).then(()=>{
 if(sceneReady&&!ended)draw()
})
const startAudioButton=$('#start-audio')
const styleIntro=$('#style-intro')
let gameStarted=false
let introStarted=null
let tutorialStarted=null
let tutorialDismissed=null
let openingPreviewPlayed=false
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
const introDuration=1500
function unlockWhilePlaying(){
 if(gameStarted)unlock()
}
for(const gesture of ['touchstart','touchend','pointerup','click','keydown']){
 document.addEventListener(gesture,unlockWhilePlaying,{capture:true,passive:true})
}
document.addEventListener('pointerdown',event=>{
 if(event.pointerType==='mouse')unlockWhilePlaying()
},{capture:true,passive:true})
async function recordPlay(){
 const endpoint=$('meta[name="aquadrop-play-counter"]')?.content
 if(!endpoint||!crypto.randomUUID)return
 const eventId=crypto.randomUUID()
 for(let attempt=0;attempt<2;attempt++){
  try{
   const response=await fetch(endpoint,{method:'POST',body:eventId,keepalive:true})
   if(response.ok||response.status<500)return
  }catch{}
 }
}
startAudioButton.onclick=()=>{
 if(gameStarted)return
 // Start audio inside the native click without making gameplay wait for WebKit.
 const audioStarted=unlock()
 gameStarted=true
 startAudioButton.hidden=true
 if(state.styleIntroDone)$('#brand').disabled=false
 else introStarted=performance.now()
 $('#board-volume').hidden=false
 const loading=$('#loading')
 loading.setAttribute('aria-hidden','true')
 loading.dataset.ready=''
 void recordPlay()
 void audioStarted.then(running=>{if(running&&!document.hidden)sound('start')})
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)resumeAudio()
})
window.addEventListener('pageshow',()=>{if(document.hasFocus())resumeAudio()})
dialog.onpointerover=event=>{
 const button=event.target.closest('button,.menu-credit')
 if(event.pointerType!=='mouse'||!button||button.contains(event.relatedTarget))return
 const bounds=button.getBoundingClientRect()
 menuSound('hover',.1+.02*Math.hypot(event.movementX,event.movementY),1.45,
  (bounds.left+bounds.width/2)/innerWidth*2-1)
}
let touchMenu=false
function activateMenu(){
 if(touchMenu)menuSound('hover',1,1.45)
 else menuSound('release',1,1.585)
}
dialog.onpointerdown=event=>{
 touchMenu=event.pointerType==='touch'||event.pointerType==='pen'
 if(event.pointerType==='mouse'&&event.target.closest('button,.menu-credit'))menuSound('select',1,2.82)
}
function panel(title,items){
 setAlarm(0);stop("score");scorePlaying=false;drag=null
 dialog.classList.remove("result-screen")
 dialog.classList.toggle("main-menu",title==="AquaDrop")
 dialog.classList.toggle("style-menu",title==="style")
 dialog.replaceChildren()
 const h=document.createElement('h2');h.textContent=title;dialog.append(h)
 for(const [name,action] of items){
  const el=document.createElement(action?'button':'p')
  if(name==='back'&&action){
   el.className='back-button'
   el.setAttribute('aria-label','Back')
  }else el.textContent=name
  if(title==='AquaDrop' && (name==='new game'||name==='scores'))
   el.classList.add('menu-group-start')
  if(action)el.onclick=()=>{activateMenu();action()}
  dialog.append(el)
 }
 if(!dialog.open)dialog.showModal()
}
const back=['back',menu]
function scoresMenu(){
 const items=modes.map((name,mode)=>{
  const record=state.bestRuns[mode]
  const label=name+' '+state.best[mode]
  return record?[label+' · view',()=>openReplay(record,mode)]:[label]
 })
 panel('scores',[...items,back])
}
function menu(){
 const items=[
 ['new game',()=>start(state.mode)],
 ['extra modes',()=>panel('extra modes',[...modes.map((n,i)=>[n,()=>start(i)]),back])],
 ['scores',scoresMenu],
 ['style',styleMenu]]
 if(!ended)items.unshift(['resume',()=>dialog.close()])
 panel(ended?(state.mode===sprintMode?sprintTime(game.sprint_ticks(),true):'score '+score):'AquaDrop',items)
 const controls=document.createElement('div')
 controls.className='menu-resume-row'
 const volume=document.createElement('button')
 volume.className='menu-volume'
 configureVolumeButton(volume)
 const credit=document.createElement('a')
 credit.className='menu-credit'
 credit.textContent='by GreyKey'
 credit.href='https://github.com/theGreyKey/aquadrop'
 credit.target='_blank'
 credit.rel='noopener noreferrer'
 credit.onclick=activateMenu
 dialog.append(credit)
 const firstButton=dialog.querySelector('button')
 dialog.insertBefore(controls,firstButton)
 controls.append(volume)
 if(!ended)controls.append(firstButton)
}
function configureVolumeButton(button){
 button.type='button'
 button.onclick=event=>{
  touchMenu=event.pointerType==='touch'||event.pointerType==='pen'||touchMenu
  state.sound=!state.sound
  mute(!state.sound)
  if(!state.sound)setAlarm(0)
  updateVolumeButtons()
  if(state.sound){
   void unlock().then(running=>{if(running)activateMenu()})
  }
  save()
 }
 updateVolumeButton(button)
}

function updateVolumeButton(button){
 button.setAttribute('aria-label',state.sound?'Mute sound':'Unmute sound')
 const icon=$('#volume-'+(state.sound?'on':'off'))
 button.replaceChildren(icon.content.cloneNode(true))
}

function updateVolumeButtons(){
 document.querySelectorAll('#board-volume,.menu-volume').forEach(updateVolumeButton)
}

function createStyleRow(style){
  const row=document.createElement('button')
  row.className='style-row'
  row.type='button'
  const colors=style.colors
  row.style.setProperty('--row-background',colors[11])
  row.style.setProperty('--row-hover',colors[12])
  row.style.setProperty('--row-ink',titleInk(colors[11],colors[8],colors[9]))
  row.style.setProperty('--row-hover-ink',titleInk(colors[12],colors[9],colors[8]))
  const label=document.createElement('span')
  label.className='style-name'
  label.textContent=style.name
  const preview=document.createElement('span')
  preview.className='style-preview'
  preview.setAttribute('aria-hidden','true')
  for(const color of [colors[0],colors[1],...colors.slice(15,19)]){
   const dot=document.createElement('span')
   dot.style.backgroundColor=color
   preview.append(dot)
  }
  row.append(label,preview)
 return row
}

function showStyleIntro(){
 const wheel=styleIntro.querySelector('.style-wheel')
 const options=styles.map((style,index)=>{
  const option=createStyleRow(style)
  option.id='intro-style-'+index
  option.tabIndex=-1
  option.setAttribute('role','option')
  option.onclick=()=>scrollToStyle(index)
  return option
 })
 wheel.replaceChildren(...options)
 styleIntro.hidden=false
 steps=0
 draw()
 const rowHeight=()=>options[0].offsetHeight
 let selected=state.style
 let lastSound=-Infinity
 let wheelTimer
 function stopWheelScroll(){
  clearTimeout(wheelTimer)
  wheel.classList.remove('wheel-scrolling')
 }
 function updateSelection(index){
  options[selected].setAttribute('aria-selected','false')
  options[index].setAttribute('aria-selected','true')
  wheel.setAttribute('aria-activedescendant',options[index].id)
  selected=index
 }
 function scrollToStyle(index){
  stopWheelScroll()
  wheel.scrollTo({top:index*rowHeight(),behavior:reducedMotion.matches?'instant':'smooth'})
 }
 function previewStyle(){
  const index=Math.max(0,Math.min(options.length-1,Math.round(wheel.scrollTop/rowHeight())))
  if(index===selected)return
  updateSelection(index)
  state.style=index
  theme()
  if(performance.now()-lastSound>=70){
   menuSound('hover',.95,.7)
   lastSound=performance.now()
  }
  steps=0
  draw()
 }
 options.forEach(option=>option.setAttribute('aria-selected','false'))
 updateSelection(selected)
 wheel.scrollTop=selected*rowHeight()
 wheel.onscroll=previewStyle
 wheel.addEventListener('wheel',event=>{
  if(event.ctrlKey||!event.deltaY||Math.abs(event.deltaX)>Math.abs(event.deltaY))return
  event.preventDefault()
  const row=rowHeight()
  const scale=event.deltaMode===1?row/3:event.deltaMode===2?row:.5
  const distance=Math.max(-row,Math.min(row,event.deltaY*scale))
  wheel.classList.add('wheel-scrolling')
  wheel.scrollTop+=distance
  clearTimeout(wheelTimer)
  wheelTimer=setTimeout(()=>scrollToStyle(Math.round(wheel.scrollTop/rowHeight())),150)
 },{passive:false})
 wheel.onkeydown=event=>{
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return
  event.preventDefault()
  const index=selected+(event.key==='ArrowDown'?1:-1)
  scrollToStyle(Math.max(0,Math.min(options.length-1,index)))
 }
 const confirm=$('#accept-style')
 confirm.onclick=async()=>{
  confirm.disabled=true
  previewStyle()
  stopWheelScroll()
  wheel.onscroll=null
  state.styleIntroDone=true
  activateMenu()
  await Promise.all([
   save(),
   reducedMotion.matches?null:styleIntro.animate([{opacity:1},{opacity:0}],{duration:360,fill:'forwards'}).finished
  ])
  styleIntro.hidden=true
  tutorialStarted=performance.now()
  $('#brand').disabled=false
  draw()
 }
}

function styleMenu(){
 panel('style',[back])
 const list=document.createElement('div')
 list.className='style-list'
 list.setAttribute('role','group')
 list.setAttribute('aria-label','Color themes')
 for(const [index,style] of styles.entries()){
  const row=createStyleRow(style)
  row.setAttribute('aria-pressed',String(index===state.style))
  row.onclick=()=>{
   activateMenu()
   list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false')
   row.setAttribute('aria-pressed','true')
   state.style=index
   theme()
   save()
   draw()
  }
  list.append(row)
 }
 dialog.insertBefore(list,dialog.lastElementChild)
 const rowHeight=list.children[1].offsetTop-list.firstElementChild.offsetTop
 const selected=list.children[state.style]
 list.scrollTop=Math.max(0,selected.offsetTop-list.firstElementChild.offsetTop-list.clientHeight/2+rowHeight/2)
 let rowIndex=Math.round(list.scrollTop/rowHeight)
 let lastSound=0
 list.addEventListener('scroll',()=>{
  const now=performance.now()
  const nextRow=Math.round(list.scrollTop/rowHeight)
  if(nextRow!==rowIndex&&now-lastSound>=70){
   menuSound('hover',.95,.7)
   rowIndex=nextRow
   lastSound=now
  }
 },{passive:true})
 let target=0,wheelTime=-Infinity
 list.addEventListener('wheel',event=>{
  if(event.ctrlKey||event.deltaMode===0&&Math.abs(event.deltaY)<50)return
  event.preventDefault()
  const now=performance.now()
  if(now-wheelTime>180)target=list.scrollTop
  wheelTime=now
  const pixels=event.deltaY*(event.deltaMode===1?rowHeight:event.deltaMode===2?list.clientHeight:1)
  target=Math.max(0,Math.min(list.scrollHeight-list.clientHeight,target+pixels))
  list.scrollTo({top:target,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 },{passive:false})
}
const gainList=$('#score-gains')
function showGain(gain){
 const entry=document.createElement('span')
 entry.textContent=String(gain)
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 if(reduced){
  gainList.replaceChildren(entry)
  entry.animate([{opacity:1},{opacity:1}],{duration:1100}).onfinish=()=>entry.remove()
  return
 }

 const previous=gainList.lastElementChild
 if(previous){
  if(gainList.firstElementChild!==previous)gainList.firstElementChild.remove()
  const {opacity,transform}=getComputedStyle(previous)
  previous.getAnimations().forEach(animation=>animation.cancel())
  previous.animate([
   {opacity,transform},
   {opacity:0,transform:'translate(-.25em, -.85em)'}
  ],{duration:200,easing:'ease-out',fill:'forwards'}).onfinish=()=>previous.remove()
 }

 gainList.append(entry)
 entry.animate([
  {opacity:0,transform:'translateX(.9em)',easing:'cubic-bezier(.2,.75,.25,1)'},
  {opacity:1,transform:'translateX(0)',offset:.17},
  {opacity:1,transform:'translateX(0)',offset:.72},
  {opacity:0,transform:'translateY(-8px)'}
 ],{duration:1100,fill:'both'}).onfinish=()=>entry.remove()
}
let arenaShape,arenaRim
function resizeArena(){
 const resolution=Math.min(2,canvas.clientWidth*Math.min(devicePixelRatio||1,1.5)/(2*w+64))
 const width=Math.max(1,Math.round((2*w+64)*resolution))
 const height=Math.max(1,Math.round(704*resolution))
 if(canvas.width===width&&canvas.height===height)return false
 canvas.width=width
 canvas.height=height
 return true
}
new ResizeObserver(()=>{
 if(sceneReady&&arenaShape&&resizeArena())draw()
}).observe(canvas)

function setArenaMode(mode){
 w=mode===1?224:296
 canvas.style.aspectRatio=(2*w+64)+'/704'
 canvas.style.setProperty('--arena-ratio',(2*w+64)/704)
 document.body.style.setProperty('--board-width','min(96vw,'+(2*w+64)*.108+'dvh)')
 arenaShape=polygon(w,320,64)
 arenaRim=polygon(w+12,332,71)
 resizeArena()
}
function reset(){
 openingPreviewPlayed=false
 tutorialStarted=null
 tutorialDismissed=null
 gainList.replaceChildren()
 delay=0
 canvas.style.filter=''
 resultScore=null
 countdownSecond=0
 sprintWon=false
 setArenaMode(state.mode)
 game.reset(state.seed,state.mode);shown=frame=score=0;ended=false
}
function start(mode){
 tutorial=!state.tutorialSeen&&!state.moves?.length;state.tutorialSeen=true
 state.mode=mode;state.seed=Date.now()>>>0;state.moves=[]
 reset();sound('start');dialog.close();save()
}
function point(e){
 const r=canvas.getBoundingClientRect()
 const [zoom,angle,offsetX,offsetY]=camera
 const x=((e.clientX-r.left)/r.width*(2*w+64)-w-32)/zoom
 const y=((e.clientY-r.top)/r.height*704-352)/zoom
 return [offsetX+x*Math.cos(angle)-y*Math.sin(angle),offsetY+x*Math.sin(angle)+y*Math.cos(angle)]
}
canvas.onpointerdown=e=>{
 if(!gameStarted||introStarted!==null||!styleIntro.hidden||!game||ended||replay||drag||e.button!==0)return
 if(state.mode===sprintMode&&game.sprint_ticks()<0)return
 unlock()
 const [x,y]=point(e),id=game.pick(x,y)
 if(id){sound('select',1,1,0,10**(-3/20));canvas.setPointerCapture(e.pointerId);drag={id,x,y,dx:0,dy:0,p:e.pointerId}}
}
canvas.onpointermove=e=>{
 if(!game)return
 if(drag?.p===e.pointerId)drag.pointer=e
 else if(!drag&&e.pointerType==='mouse')hover=game.pick(...point(e))
}
function updateDrag(event){
 const [x,y]=point(event)
 drag.pointer=null
 drag.dx=x-drag.x;drag.dy=y-drag.y
 const d=Math.min(220,Math.hypot(drag.dx,drag.dy)),delta=Math.abs(d-(drag.prev||0))
 if(delta>10){sound('stretch',.5+.02*d,.1+.04*delta);drag.prev=d}
}
canvas.onpointerup=e=>{
 unlock()
 if(drag?.p!==e.pointerId)return
 updateDrag(e)
 const xPan=drag.x/640;const {id,dx,dy}=drag;drag=null
 if(Math.hypot(dx,dy)<22){sound('cancel',1,2.51);return}
 if(game.shoot(id,dx/220,dy/220)){
  const strength=Math.min(1,Math.hypot(dx,dy)/220);sound('launch',.5+2*strength,.2+.5*strength,xPan);state.moves.push([frame,id,dx/220,dy/220]);save()
 }
}
canvas.onpointerleave=()=>hover=0
canvas.onpointercancel=()=>drag=null
function circle(x,y,r,color){
 ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
}
function line(x,y,u,v,width,color){
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()
}
function polygon(x,y,cut){
 const p=new Path2D()
 p.moveTo(-x,-y);p.lineTo(x,-y);p.lineTo(x,y-cut);p.lineTo(x-cut,y);p.lineTo(cut-x,y);p.lineTo(-x,y-cut);p.closePath()
 return p
}
let delay=0,shown=0,resultScore=null,countdownSecond=0,sprintWon=false
const digits=[]
const boardOutput=$('.score-display output')
function scoreDisplay(value,out=boardOutput,digitStates=digits,elapsed=steps/60){
 const text=String(value)
 const digits=digitStates
 if(text.length!==digits.length){
  digits.length=text.length;out.replaceChildren()
  for(let i=text.length-1;i>=0;i--){
   const el=document.createElement('canvas')
   el.width=120;el.height=144
   digits[i]??={el,number:i?10:0,age:.4}
   out.append(digits[i].el)
  }
 }
 if(out.getAttribute('aria-label')!==text)out.setAttribute('aria-label',text)
 digits.forEach((d,i)=>{
  const n=Number(text[text.length-1-i])
  if(n!==d.number){d.from=d.number;d.number=n;d.age=0}
  else if(d.done===palette)return
  const t=(1-d.age/.4)**2/3
  const rgb=c=>c.slice(1).match(/../g).map(x=>parseInt(x,16))
  const target=rgb(palette[15+i%(palette.length-15)])
  const color=rgb(palette[1]).reduce((c,u,j)=>c|((u+(target[j]-u)*t)<<(8*j)),0)
  const ptr=game.digit(d.from??n,n,d.age,color)
  d.el.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(game.memory.buffer,ptr,120*144*4),120),0,0)
  d.done=d.age>=.4?palette:null
  d.age=Math.min(.4,d.age+elapsed)
 })
}
function sprintTime(ticks,precise=false){
 const time=replayStamp(Math.max(0,ticks))
 return precise?time+'.'+String(Math.floor(ticks*100/60)%100).padStart(2,'0'):time
}
function showResult(animate=true){
 ended=true
 save()
 if(animate)sound('end')
 canvas.style.filter=''
 const sprint=state.mode===sprintMode
 const sprintFailed=sprint&&game.sprint_ticks()>=game.sprint_limit_ticks()
 const sprintTitle=sprintWon?'final time':sprintFailed?'time up':'no 4096 sobo'
 panel(sprint?sprintTitle:'final score',[
  ['view',openReplay],
  ['new game',()=>start(state.mode)],
  ['menu',menu]
 ])
 dialog.classList.add('result-screen')
 const display=document.createElement('output')
 display.className='result-score'
 dialog.querySelector('h2').after(display)
 if(sprint){
  display.classList.add('sprint-clock')
  display.classList.toggle('sprint-failed',!sprintWon)
  resultScore={display,time:sprintTime(game.sprint_ticks(),true),age:animate?0:15}
  drawResult(0)
  return
 }
 resultScore={display,digits:[{el:document.createElement('canvas'),number:10,age:0}],age:animate?0:15}
 const firstDigit=resultScore.digits[0].el
 firstDigit.width=120
 firstDigit.height=144
 display.append(firstDigit)
 drawResult(0)
}

function drawResult(elapsed){
 const result=resultScore
 result.age+=elapsed
 if(result.time){
  const time=result.time.slice(0,Math.floor(result.age*4))
  if(result.display.textContent!==time)result.display.textContent=time
 }else{
  const value=Math.ceil(score*(1-Math.exp(-4*(result.age+1/60))))
  scoreDisplay(value,result.display,result.digits,elapsed)
 }
 dialog.style.setProperty('--result-white',Math.exp(-.5*result.age))
 dialog.style.setProperty('--result-flash',result.age<.45?Math.exp(-13*result.age):0)
}

const replayPanel=$('#replay-panel')
const replaySlider=$('#replay-position')
const replayPlayButton=$('#replay-play')
const replayForwardButton=replayPanel.querySelector('[data-action=forward]')
const replaySkipFrames=10*60
const replayHoldDelay=350
let forwardPress=null
let suppressForwardClick=false
let scrubPointer=null
let replay=null
function replayStamp(tick){
 const seconds=Math.floor(tick/60)
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}
function updateReplayControls(){
 const visibleFrame=replay.target??frame
 replaySlider.value=visibleFrame
 replaySlider.style.setProperty('--progress',((visibleFrame/(replay.end||1))*100)+'%')
 const speedLabel=replay.speed===2?'    2×':''
 $('#replay-time').textContent='replay    '+replayStamp(visibleFrame)+' / '+replayStamp(replay.end)+speedLabel
 replayPlayButton.dataset.icon=replay.playing?'pause':'play'
 replayPlayButton.setAttribute('aria-label',replay.playing?'Pause replay':'Play replay')
}
function openReplay(record,mode=state.mode){
 game.keep_run()
 const run=record??{seed:state.seed,frame,moves:state.moves}
 replay={mode,seed:run.seed,moves:run.moves,end:run.frame,liveFrame:frame,
  liveShown:shown,liveDelay:delay,liveCountdown:countdownSecond,
  fromScores:Boolean(record),cursor:run.moves.length,playing:false,speed:1,target:null}
 if(record){
  setArenaMode(mode)
  game.reset(run.seed,mode)
  frame=0
  replay.cursor=0
  delay=0
  canvas.style.filter=''
 }
 replaySlider.max=run.frame
 replayPanel.hidden=false
 document.body.classList.add('viewing-replay')
 dialog.close()
 if(record)draw()
 updateReplayControls()
}
function seekReplay(target,playing=false){
 const startingSeek=replay.target===null
 replay.playing=playing
 replay.target=Math.max(0,Math.min(replay.end,target))
 time=0
 if(startingSeek){
  gainList.replaceChildren()
  stop('score')
  setAlarm(0)
 }
 updateReplayControls()
}
function advanceReplay(){
 while(replay.cursor<replay.moves.length&&replay.moves[replay.cursor][0]===frame){
  const [,id,x,y]=replay.moves[replay.cursor++]
  if(game.shoot(id,x,y)&&replay.target===null){
   const strength=Math.min(1,Math.hypot(x,y))
   sound('launch',.5+2*strength,.2+.5*strength)
  }
 }
 game.step()
 frame++
}
function drawReplay(now){
 if(replay.target!==null){
  const checkpoint=replay.fromScores?-1:game.seek_checkpoint(replay.target,frame)
  if(checkpoint>=0){
   frame=checkpoint
   replay.cursor=replay.moves.findIndex(([tick])=>tick>=frame)
   if(replay.cursor<0)replay.cursor=replay.moves.length
  }else if(frame>replay.target){
   game.reset(replay.seed,replay.mode)
   replay.cursor=0
   canvas.style.filter=''
   frame=0
  }
  const deadline=performance.now()+7
  while(frame<replay.target&&performance.now()<deadline)advanceReplay()
  game.view(90)
  if(frame>=replay.target){
   replay.target=null
   steps=0
   draw()
   updateReplayControls()
  }
  return
 }
 if(!replay.playing)return
 time+=Math.min(100,now-last)*replay.speed
 steps=0
 while(time>=1000/60&&frame<replay.end){
  advanceReplay()
  time-=1000/60
  steps++
 }
 if(frame===replay.end)replay.playing=false
 if(steps)draw()
 updateReplayControls()
}
function closeReplay(){
 endForwardPress()
 scrubPointer=null
 replaySlider.classList.remove('scrubbing')
 const {fromScores,liveFrame,liveShown,liveDelay,liveCountdown}=replay
 frame=liveFrame
 game.restore_run()
 if(fromScores)setArenaMode(state.mode)
 replay=null
 time=0
 replayPanel.hidden=true
 document.body.classList.remove('viewing-replay')
 stop('score')
 setAlarm(0)
 shown=liveShown
 delay=liveDelay
 countdownSecond=liveCountdown
 steps=0
 canvas.style.filter=''
 draw()
 if(fromScores)scoresMenu()
 else showResult(false)
}
replaySlider.oninput=()=>{
 if(scrubPointer!==null){
  updateReplayControls()
  return
 }
 seekReplay(Number(replaySlider.value))
}
function scrubReplay(event){
 const track=replaySlider.getBoundingClientRect()
 const progress=(event.clientX-track.left)/track.width
 seekReplay(Math.round(progress*replay.end))
}
replaySlider.onpointerdown=event=>{
 if(!replay||scrubPointer!==null||event.button!==0)return
 event.preventDefault()
 scrubPointer=event.pointerId
 replaySlider.classList.add('scrubbing')
 replaySlider.setPointerCapture(scrubPointer)
 scrubReplay(event)
}
replaySlider.onpointermove=event=>{
 if(event.pointerId===scrubPointer)scrubReplay(event)
}
replaySlider.onpointerup=event=>{
 if(event.pointerId!==scrubPointer)return
 scrubReplay(event)
 endScrub(event)
}
function endScrub(event){
 if(event.pointerId!==scrubPointer)return
 scrubPointer=null
 replaySlider.classList.remove('scrubbing')
}
replaySlider.onpointercancel=endScrub
replaySlider.onlostpointercapture=endScrub
function skipReplay(direction){
 seekReplay((replay.target??frame)+direction*replaySkipFrames,replay.playing)
}
function endForwardPress(event){
 if(!forwardPress||(event&&event.pointerId!==forwardPress.pointerId))return
 const {timer,wasPlaying}=forwardPress
 forwardPress=null
 clearTimeout(timer)
 if(replay.speed===2){
  replay.speed=1
  replay.playing=wasPlaying&&(replay.target??frame)<replay.end
  time=0
  updateReplayControls()
 }
}
replayForwardButton.onpointerdown=event=>{
 if(!replay||forwardPress||!event.isPrimary||event.button!==0)return
 suppressForwardClick=false
 replayForwardButton.setPointerCapture(event.pointerId)
 const timer=setTimeout(()=>{
  suppressForwardClick=true
  replay.speed=2
  if((replay.target??frame)>=replay.end)seekReplay(0,true)
  else{
   replay.playing=true
   time=0
   updateReplayControls()
  }
 },replayHoldDelay)
 forwardPress={pointerId:event.pointerId,wasPlaying:replay.playing,timer}
}
replayForwardButton.onpointerup=endForwardPress
replayForwardButton.onpointercancel=endForwardPress
replayForwardButton.onlostpointercapture=endForwardPress
replayForwardButton.oncontextmenu=event=>{if(replay)event.preventDefault()}
replayForwardButton.onclick=event=>{
 if(suppressForwardClick&&event.detail!==0){
  suppressForwardClick=false
  return
 }
 menuSound('hover',1,1.45)
 skipReplay(1)
}
replayPanel.querySelector('[data-action=rewind]').onclick=()=>{
 menuSound('hover',1,1.45)
 skipReplay(-1)
}
replayPlayButton.onclick=()=>{
 menuSound('hover',1,1.45)
 if((replay.target??frame)>=replay.end)seekReplay(0,true)
 else{
  replay.playing=!replay.playing
  time=0
  updateReplayControls()
 }
}
replayPanel.querySelector('[data-action=close]').onclick=()=>{
 menuSound('hover',1,1.45)
 closeReplay()
}


function mergeFlash(remaining,radius){
 const progress=Math.min(1,remaining*60000/(Math.log(100)*Math.PI*(radius+12)**2))
 return progress*(2-progress)
}
function drawMergeShadow(x,y,radius,flash){
 const inner=(radius+12)*.5
 const outer=inner+256
 const shadow=ctx.createRadialGradient(x,y,inner,x,y,outer)
 for(let i=0;i<=8;i++){
  const t=i/8
  shadow.addColorStop(t,'rgba(0,0,0,'+(.1*flash*(1-t*t*(3-2*t)))+')')
 }
 ctx.fillStyle=shadow
 ctx.fillRect(x-outer,y-outer,2*outer,2*outer)
}
function draw(){
 const openingFrame=introStarted===null?time*60/1000:
  Math.max(0,Math.min(90,(performance.now()-introStarted)*60/1000)-frame)
 const ptr=game.view(replay||!styleIntro.hidden||openingPreviewPlayed?90:openingFrame),a=new Float32Array(game.memory.buffer,ptr)
 const sprint=(replay?.mode??state.mode)===sprintMode
 const sprintTicks=sprint?game.sprint_ticks():0
 const [bg,rim,,track,fill,,danger,ink]=palette
 ctx.setTransform(canvas.width/(2*w+64),0,0,canvas.height/704,canvas.width/2,canvas.height/2)
 ctx.clearRect(-w-32,-352,2*w+64,704)
 for(let i=0;i<camera.length;i++)camera[i]=a[9+i]
 ctx.save();ctx.scale(a[9],a[9]);ctx.rotate(-a[10]);ctx.translate(-a[11],-a[12])
 ctx.lineJoin=ctx.lineCap='round'
 const arena=arenaShape
 ctx.strokeStyle=rim;ctx.lineWidth=24;ctx.stroke(arenaRim)
 ctx.fillStyle=bg;ctx.fill(arena)
 for(let i=0;i<2;i++){
  const s=i?1:-1,x=s*(w+12),c=a[7+i]?danger:fill,e=64*Math.max(.01,a[3+i]/3)
  line(x,-184,x,-56,8,track);line(x,-120-e,x,-120+e,8,c)
  line(s*80,-332,s*(w-16),-332,8,track)
  line(s*Math.min(w-16,a[14+i]),-332,s*(w-16),-332,8,fill)
  ctx.save();ctx.clip(arena)
  circle(s*(w+32+a[5+i]),-120,64,rim);circle(s*(w+32+a[5+i]),-120,56,c)
  ctx.restore()
 }
 for(let j=17;j<17+a[16];j+=4){
  if(!sprint&&a[j+3]>0)showGain(a[j+3])
  const pitch=15000/(Math.PI*a[j+2]**2)
  sound('merge',pitch,Math.max(.6,1-Math.hypot(a[j],a[j+1])/2000)*.47/Math.sqrt(pitch),a[j]/640)
 }
 const endingAlarm=a[13]>=169
 const warning=!replay&&(a[7]||a[8])&&(!a[13]||endingAlarm)&&!dialog.open
 setAlarm(warning?.32:0,.55*(a[8]-a[7]))
 if(!replay&&!delay&&a[13]){
  drag=null
  sound('loss',1,.355)
 }
 delay=a[13]
 let k=17+a[16]
 const marks=[]
 ctx.save();ctx.clip(arena)
 for(let i=0,index=k;i<a[0];i++){
  const [, ,x,y, , ,nodes, ,flash,radius]=a.subarray(index,index+10)
  if(flash>0)drawMergeShadow(x,y,radius,mergeFlash(flash,radius))
  index+=10+nodes*2
 }
 let aimOrigin
 for(let i=0;i<a[0];i++){
  const [id,v,x,y,angle,ready,n,merged,flash,radius]=a.subarray(k,k+10);k+=10
   let tier=0
  while(2*v>3*2**tier)tier++
  const color=palette[15+tier%(palette.length-15)]
  let cx=0,cy=0
  ctx.beginPath()
  ctx.moveTo(a[k],a[k+1])
  const tension=.62/3
  let previous=k+2*(n-1),current=k,next=k+2
  for(let node=0;node<n;node++){
   const after=next+2<k+2*n?next+2:k
   const px=a[current],py=a[current+1],nx=a[next],ny=a[next+1]
   ctx.bezierCurveTo(
    px+tension*(nx-a[previous]),py+tension*(ny-a[previous+1]),
    nx-tension*(a[after]-px),ny-tension*(a[after+1]-py),nx,ny)
   cx+=px;cy+=py
   previous=current;current=next;next=after
  }
  k+=2*n;ctx.closePath();ctx.fillStyle=color;ctx.fill()
  if(drag?.id===id||(!drag&&hover===id)){ctx.strokeStyle=ink;ctx.lineWidth=drag?8:4;ctx.stroke()}
  const brightness=mergeFlash(flash,radius)
  if(brightness>0){
   ctx.globalAlpha=brightness;ctx.fillStyle='white';ctx.fill();ctx.globalAlpha=1
  }
  ctx.save();ctx.translate(cx/n,cy/n);ctx.rotate(angle);ctx.fillStyle=bg;ctx.globalAlpha=merged?1:.4
  ctx.font='15px score';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(v,0,0);if(brightness>0){ctx.fillStyle='black';ctx.globalAlpha=brightness;ctx.fillText(v,0,0)}ctx.restore()
  if(ready)marks.push([x,id])
  if(drag?.id===id)aimOrigin={x,y}
 }
 if(aimOrigin){
  const {x,y}=aimOrigin
  const d=Math.min(220,Math.hypot(drag.dx,drag.dy)),r=Math.atan2(drag.dy,drag.dx)
  circle(x,y,16,ink+'42')
  if(d>16){
   const tipX=x+Math.cos(r)*d,tipY=y+Math.sin(r)*d
   const halfAngle=(85-65*d/220)*Math.PI/180
   const wingLength=d*.25
   ctx.beginPath()
   ctx.moveTo(x+16*Math.cos(r),y+16*Math.sin(r))
   ctx.lineTo(tipX,tipY)
   ctx.moveTo(tipX-wingLength*Math.cos(r-halfAngle),tipY-wingLength*Math.sin(r-halfAngle))
   ctx.lineTo(tipX,tipY)
   ctx.lineTo(tipX-wingLength*Math.cos(r+halfAngle),tipY-wingLength*Math.sin(r+halfAngle))
   ctx.lineWidth=Math.min(16,1400/d)
   ctx.lineCap='round'
   ctx.lineJoin='round'
   ctx.strokeStyle=ink
   ctx.stroke()
  }
 }
 for(const [x,id] of marks)circle(x,-320,drag?.id===id?8:4,ink+((drag?.id??hover)===id?'ff':'80'))
 ctx.restore()
 if(delay){
  const passed=180-delay
  const fade=(1-1.35/60)**passed
  ctx.globalAlpha=fade
  ctx.fillStyle=danger
  ctx.fillRect(-1024,-120-64*fade,2048,128*fade)
  canvas.style.filter='invert('+((1-4/60)**passed)+')'
 }
 ctx.restore()
 score=a[1]
 const best=state.best[state.mode]
 if(!replay&&(score>best||(score>0&&score===best&&!state.bestRuns[state.mode]))){
  state.best[state.mode]=score
  state.bestRuns[state.mode]={seed:state.seed,frame,moves:state.moves.slice()}
  save()
 }
 shown+=(score-shown)*(1-Math.exp(-4*steps/60))
 const counting=!sprint&&!replay&&Math.ceil(shown)<score&&!delay&&!dialog.open&&!a[2]&&state.sound
 if(counting&&steps)sound('score',1+.05*(score-Math.ceil(shown)))
 if(!counting&&scorePlaying)stop('score')
 scorePlaying=counting
 if(sprint){
  const second=Math.ceil(Math.max(0,-sprintTicks)/60)
  if(second!==countdownSecond){
   if(gameStarted&&!replay&&steps)sound('countdown',second?1:2,3)
   countdownSecond=second
  }
  if(second){
   ctx.font='80px score';ctx.textAlign='center';ctx.textBaseline='middle'
   ctx.fillStyle=ink;ctx.fillText(second,0,0)
   ctx.fillStyle=palette[9]
   ctx.font='44px score'
   const goalWidth=ctx.measureText('4096').width
   ctx.font='32px menu'
   const labelWidth=ctx.measureText('Merge to').width
   const start=-(labelWidth+12+goalWidth)/2
   ctx.textAlign='left'
   ctx.fillText('Merge to',start,88)
   ctx.font='44px score'
   ctx.fillText('4096',start+labelWidth+12,88)
   ctx.textAlign='center'
   ctx.font='32px menu'
   ctx.fillText('as fast as you can',0,134)
  }
 }
 if(!replay&&sprintTicks>=0&&styleIntro.hidden&&state.styleIntroDone&&tutorial){
  const now=performance.now()
  if(state.moves.length&&tutorialDismissed===null)tutorialDismissed=now
  const fadeIn=tutorialStarted===null||reducedMotion.matches?1:Math.min(1,(now-tutorialStarted)/350)
  const fadeOut=tutorialDismissed===null?1:reducedMotion.matches?0:Math.max(0,1-(now-tutorialDismissed)/220)
  if(fadeOut===0)tutorial=false
  else{
   ctx.globalAlpha=fadeIn*fadeOut
   ctx.font='27px menu';ctx.textAlign='center';ctx.fillStyle=palette[9]
   ctx.fillText('drag to aim',0,-28)
   ctx.fillText('release to launch',0,20)
   ctx.globalAlpha=1
  }
 }
 if(sprint){
  digits.length=0
  const remaining=game.sprint_limit_ticks()-Math.max(0,sprintTicks)
  const time=sprintTime(Math.ceil(remaining/60)*60)
  if(boardOutput.textContent!==time){
   boardOutput.textContent=time
   boardOutput.setAttribute('aria-label',time)
  }
 }else scoreDisplay(replay?score:Math.ceil(shown))
 if(!replay){
  sprintWon=sprint&&a[2]===2
  if(gameStarted&&a[2]&&!ended)showResult()
 }
}
const wasi={proc_exit(){throw Error('WASM exit')},fd_write:()=>0,fd_seek:()=>0,fd_close:()=>0}
game=(await WebAssembly.instantiate(wasm,{wasi_snapshot_preview1:wasi})).exports
game._initialize?.()
async function restoreSavedRun(){
 const {moves,frame:savedFrame=0}=state
 if(!Array.isArray(moves)||!Number.isSafeInteger(savedFrame)||savedFrame<0)
  throw new Error('Invalid saved run')
 reset()
 const restoreDeadline=performance.now()+4000
 let sliceDeadline=performance.now()+8
 let cursor=0
 while(frame<savedFrame || cursor<moves.length){
  while(cursor<moves.length&&moves[cursor][0]<=frame){
   const [tick,id,x,y]=moves[cursor++]
   if(tick!==frame||!Number.isSafeInteger(id)||!Number.isFinite(x)||!Number.isFinite(y)||!game.shoot(id,x,y))
    throw new Error('Invalid saved move')
  }
  if(frame>=savedFrame&&cursor>=moves.length)break
  game.step()
  frame++
  if(performance.now()>=sliceDeadline){
   if(performance.now()>=restoreDeadline)throw new Error('Saved run took too long to restore')
   await new Promise(resolve=>setTimeout(resolve,0))
   sliceDeadline=performance.now()+8
  }
 }
 // Restoring a run should not replay historical notifications or score audio.
 const restored=game.view(0)
 shown=score=new Float32Array(game.memory.buffer,restored,2)[1]
}
if(state.moves!=null){
 try{
  await restoreSavedRun()
 }catch(error){
  console.warn('Could not restore saved run. Starting a new game.',error)
  const mode=Number.isInteger(state.mode)&&modes[state.mode]?state.mode:1
  start(mode)
 }
}else start(1)
configureVolumeButton($('#board-volume'))
$('#brand').onclick=event=>{
 if(replay){closeReplay();return}
 unlock()?.then(running=>{if(running)startAudioButton.hidden=true})
 menuSound(event.pointerType==='touch'?'hover':'select')
 menu()
}
dialog.oncancel=e=>{if(ended)e.preventDefault()}
document.onvisibilitychange=()=>{if(document.hidden){save();if(replay){endForwardPress();replay.playing=false;updateReplayControls()}else if(gameStarted&&styleIntro.hidden&&!dialog.open)menu()}}
window.onpagehide=save
let last=performance.now(),time=0
sceneReady=true
draw()
function loop(now){
 if(replay){
  drawReplay(now)
  last=now
  requestAnimationFrame(loop)
  return
 }
 if(introStarted!==null){
  steps=0
  if(reducedMotion.matches||now-introStarted>=introDuration){
   introStarted=null
   openingPreviewPlayed=true
   showStyleIntro()
  }else draw()
  last=now
  requestAnimationFrame(loop)
  return
 }
 if(gameStarted&&dialog.classList.contains('result-screen')&&resultScore)
  drawResult(Math.min(.1,(now-last)/1000))
 if(gameStarted&&styleIntro.hidden&&!dialog.open&&!ended){
  if(drag?.pointer)updateDrag(drag.pointer)
  time+=Math.min(100,now-last)
  steps=0;while(time>=1000/60){steps++;if(drag)game.pull(drag.id,drag.dx/220,drag.dy/220);game.step();frame++;time-=1000/60}
  if(steps||drag)draw()
 }
 last=now;requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
// Give audio a short head start while keeping a stalled request off the critical path.
let audioWait
try{
 await Promise.race([audioReady,new Promise(resolve=>{audioWait=setTimeout(resolve,4000)})])
}finally{
 clearTimeout(audioWait)
}
