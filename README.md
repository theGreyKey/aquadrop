# AquaDrop

**[Play AquaDrop in your browser](https://aquadrop.pages.dev/)**

AquaDrop is a C++ recreation of **Sobosuba** for the web. Drag a soft drop to aim, release to launch, and merge matching drops into bigger ones. The board flexes and shakes as you play, and the narrow layout fits a phone in portrait mode.

<p align="center">
  <img src="media/gameplay.gif" width="320" alt="AquaDrop gameplay in a mobile browser">
</p>

The entire game fits in **about 1.41 MB**, including fonts and stereo audio. The C++ simulation runs at a fixed 60 Hz in WebAssembly. Canvas 2D draws the board, and IndexedDB saves your progress and settings on the device. A native stress test with 552 soft-body nodes averaged about 70 microseconds per simulation tick on the development PC.

## Performance comparison

![AquaDrop Web and the Sobosuba Steam Demo compared on file size and private RAM](media/performance-1.41mb.png)

Compared with [Sobosuba Steam Demo](https://store.steampowered.com/app/1946560/) build 26499787.

## Build from source

Install Python, FFmpeg, and PowerShell. From the repository root, run the following commands.

```powershell
python -m pip install numpy scipy
python -m pip install --target build/zig ziglang==0.14.1
./platform/web/build.ps1
```

The build writes a static site to `build/web`. Double-click [Play Web.cmd](<Play Web.cmd>) or run `python -m http.server 8731 --directory build/web` and open [localhost:8731](http://localhost:8731/).

## Credits

AquaDrop is an unofficial recreation of Sobosuba. The project code is released under the [Apache License 2.0](LICENSE). See [Third-party notices](THIRD_PARTY_NOTICES.txt) for asset credits and licenses.
