$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot/../..
& ./build/zig/ziglang/zig.exe c++ -target wasm32-wasi -mexec-model=reactor -std=c++20 -O3 -s -fno-exceptions -Icore/game core/game/game.cpp platform/web/bridge.cpp '-Wl,--export=reset,--export=step,--export=pick,--export=shoot,--export=view,--export=digit,--export=pull,--export=keep_run,--export=restore_run,--export=seek_checkpoint,--export=sprint_ticks,--export=sprint_limit_ticks' -o platform/web/game.wasm
if($LASTEXITCODE){throw "WebAssembly build failed"}
& "$PSScriptRoot/package.ps1"




