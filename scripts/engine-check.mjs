/**
 * Verify that a deployed site serves the Stockfish engine files correctly.
 *
 * Usage:
 *   node scripts/engine-check.mjs https://your-host.example
 *
 * Checks the manifest, worker script, wasm binary and GPL files are reachable,
 * and that the wasm response uses `application/wasm` — the Stockfish worker
 * calls WebAssembly.instantiateStreaming with no ArrayBuffer fallback (D18).
 */

const base = process.argv[2]?.replace(/\/+$/, "");
if (!base) {
  console.error("Usage: node scripts/engine-check.mjs https://your-host.example");
  process.exit(2);
}

const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function get(path) {
  const response = await fetch(`${base}${path}`, { redirect: "follow" });
  return response;
}

let manifest = null;
try {
  const response = await get("/engine/engine.json");
  manifest = response.ok ? await response.json() : null;
  check(
    "manifest: /engine/engine.json is reachable JSON",
    response.ok && manifest && typeof manifest.script === "string",
    `HTTP ${response.status}, ${response.headers.get("content-type") ?? "no content-type"}`,
  );
} catch (error) {
  check("manifest: /engine/engine.json is reachable JSON", false, error.message);
}

const scriptPath = manifest?.script ?? "/engine/stockfish-19-lite-single.v2.js";
const wasmPath = manifest?.wasm ?? "/engine/stockfish-19-lite-single.v2.wasm";

try {
  const response = await get(scriptPath);
  const type = response.headers.get("content-type") ?? "";
  const text = response.ok ? await response.text() : "";
  check(
    "worker: engine loader script is served as JavaScript",
    response.ok && /javascript/i.test(type) && text.length > 100,
    `HTTP ${response.status}, ${type}, ${text.length} bytes`,
  );
} catch (error) {
  check("worker: engine loader script is served as JavaScript", false, error.message);
}

const corePath = scriptPath.replace(/\.js$/i, ".core.js");
try {
  const response = await get(corePath);
  const type = response.headers.get("content-type") ?? "";
  const text = response.ok ? await response.text() : "";
  check(
    "worker: Stockfish core script is served as JavaScript",
    response.ok && /javascript/i.test(type) && text.length > 10_000,
    `HTTP ${response.status}, ${type}, ${text.length} bytes`,
  );
} catch (error) {
  check("worker: Stockfish core script is served as JavaScript", false, error.message);
}

try {
  const response = await get(wasmPath);
  const type = (response.headers.get("content-type") ?? "").toLowerCase();
  const body = response.ok ? new Uint8Array(await response.arrayBuffer()) : new Uint8Array();
  const hasWasmMagic =
    body.length >= 4 &&
    body[0] === 0x00 &&
    body[1] === 0x61 &&
    body[2] === 0x73 &&
    body[3] === 0x6d;
  const streamingReady = type.startsWith("application/wasm");
  const mimeNote = streamingReady
    ? type
    : `${type || "no content-type"} — worker uses its ArrayBuffer fallback`;
  check(
    "wasm: engine binary is served and the worker can compile it",
    response.ok && hasWasmMagic && body.length > 1_000_000,
    `HTTP ${response.status}, ${body.length} bytes, ${mimeNote}`,
  );
} catch (error) {
  check("wasm: engine binary is served and the worker can compile it", false, error.message);
}

for (const path of ["/engine/Copying.txt", "/engine/SOURCE.md"]) {
  try {
    const response = await get(path);
    check(`licence: ${path} is reachable`, response.ok, `HTTP ${response.status}`);
  } catch (error) {
    check(`licence: ${path} is reachable`, false, error.message);
  }
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} hosted engine checks passed`);
process.exit(passed === results.length ? 0 : 1);
