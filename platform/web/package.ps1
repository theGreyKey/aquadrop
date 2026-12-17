$ErrorActionPreference='Stop'
$dest=Join-Path $PSScriptRoot '../../build/web'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
foreach($name in 'app.mjs','storage.mjs','index.html','game.wasm','cursor-white.png','cursor-black.png','souba-text-title.woff','favicon.png'){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $dest
}
$assets=Join-Path $PSScriptRoot '../../assets'
$ffmpeg=(Get-Command ffmpeg -CommandType Application -ErrorAction Stop).Source
& python (Join-Path $PSScriptRoot 'render_audio.py') $ffmpeg $assets (Join-Path $PSScriptRoot 'room.f32') $dest
if($LASTEXITCODE -ne 0){throw "Could not render web audio"}
$oldAudio=@('room.f32','alarm.flac','stretch.wav')
$oldAudio+= 'launch','merge','select','countdown','loss','hover','release','cancel','end','start','score' | ForEach-Object {$_+'.m4a'}
$oldAudio+= 'launch','merge','select','countdown','loss','hover','release','stretch','cancel','alarm','end','start','score' | ForEach-Object {$_+'-room.m4a'}
$oldAudio+='alarm-room.flac'
foreach($name in $oldAudio){
    $oldFile=Join-Path $dest $name
    if(Test-Path -LiteralPath $oldFile -PathType Leaf){Remove-Item -LiteralPath $oldFile}
}
Copy-Item "$assets/souba_score.ttf","$PSScriptRoot/menu-latin.ttf","$PSScriptRoot/audio.mjs","$PSScriptRoot/../../OFL.txt","$PSScriptRoot/../../THIRD_PARTY_NOTICES.txt" -Destination $dest
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'themes.json') -Destination $dest
