/*
 * HAK Stockfish worker loader (D18).
 *
 * The unmodified Stockfish worker in `stockfish-19-lite-single.core.js` loads
 * its `.wasm` with `WebAssembly.instantiateStreaming` and has no fallback.
 * Some static hosts (Hostinger among them) serve `.wasm` files as
 * `text/plain`, which makes streaming compilation fail with "Incorrect
 * response MIME type. Expected 'application/wasm'."
 *
 * This tiny wrapper is served at the worker URL, so the engine still derives
 * its wasm URL from this script's location. It adds an ArrayBuffer fallback
 * when the response MIME is not `application/wasm` (or streaming fails for
 * any other reason), then imports the original engine script unchanged.
 */
(function () {
  var streaming = WebAssembly.instantiateStreaming;
  if (typeof streaming !== "function") return;

  var robustStreaming = async function (source, imports) {
    var response = await source;
    var type = (response.headers.get("content-type") || "").toLowerCase();

    if (type.indexOf("application/wasm") !== 0) {
      var bytes = await response.arrayBuffer();
      return WebAssembly.instantiate(bytes, imports);
    }

    // Keep a copy in case streaming rejects for a reason other than MIME.
    var backup = response.clone();
    try {
      return await streaming.call(WebAssembly, response, imports);
    } catch {
      var fallbackBytes = await backup.arrayBuffer();
      return WebAssembly.instantiate(fallbackBytes, imports);
    }
  };

  try {
    Object.defineProperty(WebAssembly, "instantiateStreaming", {
      value: robustStreaming,
      configurable: true,
      writable: true,
    });
  } catch {
    WebAssembly.instantiateStreaming = robustStreaming;
  }
})();

importScripts("./stockfish-19-lite-single.core.js");
