let context, master
const buffers = new Map(), voices = new Map()
let audioLoading
let mergeLane = 0, muted = false, alarmLevel = 0, alarmPan = 0
const samples = 'launch merge select countdown loss _ hover release stretch cancel alarm end start score'.split(' ')
const ceilings = [.45,.23,.42,.65,.34,0,.74,.43,.3,.68,.16,.68,.55,.38]
const lanes = {release:'release',cancel:'release',loss:'cue',end:'cue',start:'cue',countdown:'cue'}

async function fetchAudioAsset(name){
 const response=await fetch('./'+name+'?v=awards-replay')
 if(!response.ok)throw new Error('HTTP '+response.status+' for '+name)
 return response
}

export function prepareAudio(){
 if(audioLoading)return audioLoading
 const Decoder=window.OfflineAudioContext||window.webkitOfflineAudioContext
 if(!Decoder)return Promise.resolve()
 const decoder=new Decoder(2,1,44100)
 audioLoading=Promise.all([
  fetchAudioAsset('sounds.m4a').then(response=>response.arrayBuffer()),
  fetchAudioAsset('sounds.json').then(response=>response.json())
 ]).then(async ([bytes,cues])=>{
  const audio=await new Promise((resolve,reject)=>decoder.decodeAudioData(bytes,resolve,reject))
  for(const [name,[offset,length]] of Object.entries(cues)){
   const clip=decoder.createBuffer(2,length,audio.sampleRate)
   for(let channel=0;channel<2;channel++)
    clip.getChannelData(channel).set(audio.getChannelData(channel).subarray(offset,offset+length))
   buffers.set(name,clip)
  }
 }).catch(error=>console.warn('Sound unavailable',error))
 return audioLoading
}

function enablePlaybackSession() {
 if (!navigator.audioSession) return
 try {
  if (navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'
 } catch {
  // AudioSession support varies across Safari versions and browser contexts.
 }
}

export function unlock() {
 if (muted) return Promise.resolve(true)
 enablePlaybackSession()
 if (!context) {
  const AudioEngine = window.AudioContext || window.webkitAudioContext
  if (!AudioEngine) return Promise.resolve(false)
  context = new AudioEngine()
  master = context.createGain()
  master.gain.value = 1
  master.connect(context.destination)
 }
 const running = resumeAudio()
 if (context.state !== 'running') {
  // Schedule a valid silent buffer within the gesture while older iOS resumes the context.
  const source = context.createBufferSource()
  source.buffer = context.createBuffer(1, 1, context.sampleRate)
  source.connect(master)
  source.onended = () => source.disconnect()
  source.start()
 }
 return running
}

export function resumeAudio() {
 if (muted || !context) return Promise.resolve(false)
 const running = context.state !== 'running'
  ? context.resume().then(() => context.state === 'running', () => false)
  : Promise.resolve(true)
 return running.then(ready => {
  if (ready) ensureAlarm()
  return ready
 })
}

export function mute(value) {
 muted = value
 if (master) master.gain.setTargetAtTime(value ? 0 : 1, context.currentTime, .008)
}

export function stop(lane) {
 const voice = voices.get(lane)
 if (!voice) return
 voices.delete(lane)
 const now = context.currentTime
 const gain = voice.volume.gain
 if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now)
 else {
  const value = gain.value
  gain.cancelScheduledValues(now)
  gain.setValueAtTime(value, now)
 }
 voice.volume.gain.setTargetAtTime(0, now, .004)
 voice.source.stop(now + .025)
}

export function play(name, pitch = 1, gain = 1, pan = 0, level = 1) {
 const buffer = buffers.get(name)
 if (!buffer || context?.state !== 'running' || muted) return
 const lane = name === 'merge' ? 'merge' + (mergeLane++ % 3) : lanes[name] || name
 const rate = Math.max(name === 'merge' ? .55 : name === 'hover' ? .1 : .25, Math.min(pitch, name === 'score' ? 2.3 : 5))
 const active = voices.get(lane)
 if (name === 'score' && active) {
  active.source.playbackRate.value = rate
  return
 }
 if (name === 'alarm' && active) return
 stop(lane)
 const source = context.createBufferSource(), volume = context.createGain()
 const split=context.createChannelSplitter(2), join=context.createChannelMerger(2)
 const left=context.createGain(),right=context.createGain()
 const voice = {source, volume, left, right}
 const nodes=[source,volume,split,join,left,right]
 voices.set(lane, voice)
 source.onended = () => {
  if (voices.get(lane) === voice) voices.delete(lane)
  for (const node of nodes) node.disconnect()
 }
 source.buffer = buffer
 source.loop = name === 'alarm'
 source.playbackRate.value = rate
 volume.gain.value = name === 'alarm' ? 0 : Math.min(gain * .46, ceilings[samples.indexOf(name)]) *
  (name === 'score' ? .5 * 10 ** (-3 / 20) : name === 'end' ? 1.059 : 1.496) * 1.4125 * level
 source.connect(volume).connect(split)
 split.connect(left,0);split.connect(right,1)
 left.connect(join,0,0);right.connect(join,0,1)
 join.connect(master)
 setPan(voice,pan,0)
 source.start()
 if (name === 'alarm') setAlarm(alarmLevel, alarmPan)
}

function setPan(voice,pan,smoothing){
 const balance=Math.max(-.92,Math.min(.92,pan*1.45))
 const left=Math.sqrt(1-balance),right=Math.sqrt(1+balance)
 if(smoothing){
  voice.left.gain.setTargetAtTime(left,context.currentTime,smoothing)
  voice.right.gain.setTargetAtTime(right,context.currentTime,smoothing)
 }else{
  voice.left.gain.value=left
  voice.right.gain.value=right
 }
}
let alarmStop = 0
function ensureAlarm() {
 if (alarmLevel && !voices.has('alarm')) play('alarm')
}
export function setAlarm(level, pan = alarmPan) {
 const previous = alarmLevel
 alarmLevel = muted ? 0 : level
 alarmPan = pan
 const voice = voices.get('alarm')
 if (!voice) {
  ensureAlarm()
  return
 }
 const now = context.currentTime
 if (alarmLevel === previous && voice.pan === pan) return
 voice.pan = pan
 clearTimeout(alarmStop)
 setPan(voice,pan,.04)
 voice.volume.gain.setTargetAtTime(Math.min(alarmLevel * .46, .16) * 1.496 * 1.4125, now, alarmLevel ? .055 : .104)
 if (!alarmLevel) alarmStop = setTimeout(() => {if (!alarmLevel) stop('alarm')}, 480)
}
