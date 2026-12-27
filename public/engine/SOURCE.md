# Engine source and licence

The files in this directory are the **lite-single** build of Stockfish,
unmodified, taken from the npm package:

- package: `stockfish` v19.0.2 (licence GPL-3.0)
- npm: https://www.npmjs.com/package/stockfish@19.0.2
- packaging project: https://github.com/nmrugg/stockfish.js
- Stockfish upstream: https://github.com/official-stockfish/Stockfish

`Copying.txt` is the full GPL-3.0 licence text for the engine.

ChessVerse talks to this engine only over the UCI protocol through a
Web Worker; no engine source is compiled into or linked with the
application (see docs/DECISIONS.md, D2).

Regenerate these files with `node scripts/install-engine.mjs`.
