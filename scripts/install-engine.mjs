/**
 * Copy the Stockfish engine files from `node_modules` into `public/engine/`
 * so the browser can load them as a Web Worker with a matching `.wasm` next
 * to the `.js` (see the stockfish README: both files must sit side by side
 * and be served with their real MIME types).
 *
 * Why copy instead of importing: the emscripten glue resolves the `.wasm`
 * path relative to the worker script's own URL. Bundling it through Next
 * would rename the files and break that lookup; serving them statically from
 * `public/` keeps the engine byte-for-byte identical to the npm package.
 *
 * This also copies the GPL-3.0 licence text and writes SOURCE.md, which is
 * the "Corresponding Source" obligation recorded in docs/DECISIONS.md D2.
 *
 * Runs on `postinstall`, `prebuild` and `predev`; it is idempotent.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "stockfish");
const to = join(root, "public", "engine");

const FLAVOR = "lite-single";
// Upstream filenames inside the npm package.
const SOURCE_JS = `stockfish-19-${FLAVOR}.js`;
const SOURCE_WASM = `stockfish-19-${FLAVOR}.wasm`;
// Public asset tag. Bump it whenever a change to the loader, core or wasm must
// bypass stale copies already cached by a host/CDN or browser: Hostinger sends
// `Cache-Control: public, max-age=604800` for `.js`, so reusing the same worker
// URL keeps the old script alive for up to 7 days. The core derives its wasm
// URL by replacing `.js` with `.wasm`, so loader and wasm share the stem.
const ASSET_TAG = "v2";
const JS = `stockfish-19-${FLAVOR}.${ASSET_TAG}.js`;
const CORE_JS = `stockfish-19-${FLAVOR}.${ASSET_TAG}.core.js`;
const WASM = `stockfish-19-${FLAVOR}.${ASSET_TAG}.wasm`;
const LOADER = join(root, "scripts", "engine-worker-loader.js");

if (!existsSync(from)) {
  console.error(
    "[install-engine] the `stockfish` package is not installed — run `npm install` first.",
  );
  process.exit(1);
}

mkdirSync(to, { recursive: true });

for (const [sourceName, targetName] of [
  [SOURCE_JS, CORE_JS],
  [SOURCE_WASM, WASM],
]) {
  const source = join(from, "bin", sourceName);
  if (!existsSync(source)) {
    console.error(`[install-engine] missing ${source}`);
    process.exit(1);
  }
  const target = join(to, targetName);
  const same =
    existsSync(target) && statSync(target).size === statSync(source).size;
  if (!same) {
    copyFileSync(source, target);
    console.log(
      `[install-engine] copied ${targetName} (${statSync(target).size} bytes)`,
    );
  }
}

// The public worker entry is HAK's wrapper (D18): it adds a non-streaming
// WebAssembly fallback for hosts that serve `.wasm` as `text/plain`, while
// the engine itself stays unmodified in CORE_JS.
if (!existsSync(LOADER)) {
  console.error(`[install-engine] missing ${LOADER}`);
  process.exit(1);
}
copyFileSync(LOADER, join(to, JS));

// GPL-3.0 text must ship with the engine.
copyFileSync(join(from, "Copying.txt"), join(to, "Copying.txt"));

const pkg = JSON.parse(readFileSync(join(from, "package.json"), "utf8"));
const source = [
  "# Engine source and licence",
  "",
  `The files in this directory are the **${FLAVOR}** build of Stockfish,`,
  "unmodified, taken from the npm package:",
  "",
  `- package: \`${pkg.name}\` v${pkg.version} (licence ${pkg.license})`,
  `- npm: https://www.npmjs.com/package/${pkg.name}@${pkg.version}`,
  `- packaging project: https://github.com/nmrugg/stockfish.js`,
  `- Stockfish upstream: https://github.com/official-stockfish/Stockfish`,
  "",
  "`Copying.txt` is the full GPL-3.0 licence text for the engine.",
  "",
  "ChessVerse talks to this engine only over the UCI protocol through a",
  "Web Worker; no engine source is compiled into or linked with the",
  "application (see docs/DECISIONS.md, D2).",
  "",
  "Regenerate these files with `node scripts/install-engine.mjs`.",
  "",
].join("\n");

writeFileSync(join(to, "SOURCE.md"), source);

// Machine-readable description of what was copied, read by the analysis page
// so version/paths shown to the user come from the installed files rather
// than from a constant that could drift out of date.
const manifest = {
  package: pkg.name,
  version: pkg.version,
  licence: pkg.license,
  flavor: FLAVOR,
  script: `/engine/${JS}`,
  wasm: `/engine/${WASM}`,
  licenceFile: "/engine/Copying.txt",
  sourceFile: "/engine/SOURCE.md",
};
writeFileSync(join(to, "engine.json"), `${JSON.stringify(manifest, null, 2)}\n`);

console.log("[install-engine] engine ready in public/engine/");
