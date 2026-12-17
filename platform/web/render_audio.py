"""Render the Windows room response into the web samples before encoding."""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt


RATE = 44100
TAIL_FRAMES = int(RATE * .65)
WET_LEVELS = {"hover": 1.45, "score": .894737}


def render(source, response):
    with source.open("rb") as wav:
        pcm = subprocess.check_output([
            sys.argv[1], "-v", "error", "-i", "pipe:0", "-ar", str(RATE),
            "-ac", "2", "-f", "f32le", "pipe:1",
        ], stdin=wav)
    dry = np.frombuffer(pcm, dtype="<f4").reshape(-1, 2)
    filtered = sosfilt(butter(2, 182, fs=RATE, btype="highpass", output="sos"), dry, axis=0)
    wet = sum(
        fftconvolve(filtered[:, channel, None], response[channel], axes=0)
        for channel in range(2)
    )
    if source.stem == "alarm":
        # Wrap the wet tail into the next repeat to keep the existing loop period.
        wrapped = np.zeros(dry.shape)
        np.add.at(wrapped, np.arange(len(wet)) % len(dry), wet)
        wet = wrapped
    else:
        wet = wet[:len(dry) + TAIL_FRAMES]
        fade_frames = RATE // 20
        wet[-fade_frames:] *= np.linspace(1, 0, fade_frames)[:, None]

    mixed = wet * (.54 * WET_LEVELS.get(source.stem, 1.13))
    mixed[:len(dry)] += dry * .86
    peak = np.abs(mixed).max()
    return (mixed * min(1., .99 / max(peak, 1e-9))).astype("<f4"), len(dry)


def main():
    ffmpeg, assets, impulse, destination = sys.argv[1:]
    response = np.fromfile(impulse, dtype="<f4").reshape(2, -1, 2)
    clips = []
    cues = {}
    offset = 0
    padding = np.zeros((2048, 2), dtype="<f4")
    for source in sorted(Path(assets).glob("*.wav")):
        mixed, source_frames = render(source, response)
        if source.stem == "alarm" and len(mixed) != source_frames:
            raise ValueError("Alarm loop length changed")
        # Silence separates clips so the codec does not smear one cue into the next.
        cues[source.stem] = [offset + len(padding), len(mixed)]
        clips.extend((padding, mixed, padding))
        offset += len(mixed) + 2 * len(padding)
    output = Path(destination)
    subprocess.run([
        ffmpeg, "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE),
        "-ac", "2", "-i", "pipe:0", "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", str(output / "sounds.m4a"),
    ], input=np.concatenate(clips).tobytes(), check=True)
    (output / "sounds.json").write_text(json.dumps(cues, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
