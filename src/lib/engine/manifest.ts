/**
 * Description of the engine files installed in `public/engine/`.
 *
 * The file `engine.json` is written by `scripts/install-engine.mjs` straight
 * from the `stockfish` package's own `package.json`, so everything shown to
 * the user (version, paths, licence) describes the bytes that were actually
 * copied — there is no version constant in the app that could drift.
 */
export interface EngineManifest {
  /** npm package the files came from, e.g. `stockfish`. */
  package: string;
  /** Version of that package, e.g. `19.0.2`. */
  version: string;
  /** Licence identifier reported by the package, e.g. `GPL-3.0`. */
  licence: string;
  /** Build flavour copied, e.g. `lite-single`. */
  flavor: string;
  /** Worker script URL. */
  script: string;
  /** `.wasm` URL that must sit next to the script. */
  wasm: string;
  /** URL of the GPL-3.0 text. */
  licenceFile: string;
  /** URL of the corresponding-source note. */
  sourceFile: string;
}
