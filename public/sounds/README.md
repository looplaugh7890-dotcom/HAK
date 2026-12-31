# Sound effects

Short, dry, non-fatiguing UI sounds for the chess board, Ludo table,
Checkers table and UNO table (Checkers reuses `move`, `capture`, `promote`,
`win` and `draw`; UNO reuses `move`, `check`, `tick`, `capture`, `promote` and
`win` for its play, special, draw, penalty, UNO and win cues). All
files are **16-bit PCM, mono, 44100 Hz WAV** (standard `RIFF`/`WAVE`, `fmt ` +
`data` chunks), normalized to a peak of 0.85 so nothing clips.

| File | What it is | Length | Size |
| --- | --- | --- | --- |
| `move.wav` | Soft wooden knock: filtered-noise burst + ~180 Hz sine thump | 90 ms | 7.8 KB |
| `capture.wav` | Harder/lower/noisier knock with an extra contact transient | 140 ms | 12.1 KB |
| `check.wav` | Brighter, urgent double-tap (two knocks ~60 ms apart, ~330 Hz) | 132 ms | 11.4 KB |
| `castle.wav` | Double knock, rook then king: two thumps ~80 ms apart, lower than `check` | 172 ms | 14.9 KB |
| `promote.wav` | Short ascending two-note chime (C5 → G5, inharmonic bell partials) | 360 ms | 31.1 KB |
| `illegal.wav` | Dull muted thud, heavily low-passed (~90 Hz) | 70 ms | 6.1 KB |
| `win.wav` | Short pleasant ascending 3-note arpeggio (C5 → E5 → G5) | 375 ms | 32.3 KB |
| `lose.wav` | Descending 3-note arpeggio (E5 → C5 → A4), darker and quieter | 375 ms | 32.3 KB |
| `draw.wav` | Two neutral even tones (A4, 160 ms apart) | 345 ms | 29.8 KB |
| `tick.wav` | Very quiet, short high clock click (~4 kHz) | 25 ms | 2.2 KB |
| `dice.wav` | Warm dice tumble: soft felt roll bed + 7 gentle wooden knocks over ~440 ms (Ludo roll) | 440 ms | 37.9 KB |

`tick.wav` is deliberately normalized to a much lower peak (0.22) than the
other sounds so it stays a background clock tick rather than a foreground
event; every other file peaks at 0.85.

## Original works — no third-party audio licensing

Every sample here is **synthesized from scratch** by
[`scripts/generate-sounds.mjs`](../../scripts/generate-sounds.mjs): sine /
pitch-swept oscillators, additive bell partials, and seeded white noise shaped
by one-pole and state-variable filters with exponential decay envelopes. No
sample packs, no recorded audio, no third-party assets and no AI-generated
audio are involved, so these files carry **no third-party licensing
obligations** — they are original works of this project and may be used,
modified and redistributed with the rest of the codebase.

## Regenerating

```bash
node scripts/generate-sounds.mjs
```

The script uses only Node built-ins (no npm dependencies) and is fully
deterministic — the white-noise generator is seeded, so re-running it
reproduces byte-identical files. It writes the eleven `.wav` files into this
directory (creating it if needed) and then validates them, failing with a
non-zero exit code if any sound turns out silent, oversized (> 40 KB),
clipping, header-mismatched, or lacking the character it is supposed to have
(hit counts, pitch relationships, ascending/descending arpeggios, dice
tumble hits and warmth).

To change a sound, edit its `make*()` function in the script — for example
`noiseFc` (filter cutoff), `fStart`/`fEnd` (thump pitch sweep), `tau`
(decay time), or the note frequencies in the arpeggio builders — then re-run
the script.
