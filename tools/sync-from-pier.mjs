#!/usr/bin/env node
// Copies the pieces of Pier that run a book extension into tools/lib, so pier-books.mjs runs an
// extension the same way the apps do. Run it after the runtime changes in the Pier repo (its app folder):
//   node tools/sync-from-pier.mjs [path/to/pier/app]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const mac = resolve(process.argv[2] ?? join(here, "../../pier/app"));
const read = (path) => readFileSync(join(mac, path), "utf8");
const header = (from) => `// Copied from pier/app/${from} by tools/sync-from-pier.mjs. Do not edit here.\n`;

// The runtime every app wraps around an extension.
const runtime = read("src/assets/addon-formats/harbor-ebook-runtime.js");
writeFileSync(join(here, "lib/harbor-ebook-runtime.js"), header("src/assets/addon-formats/harbor-ebook-runtime.js") + runtime);

// The language pieces (URL, atob, TextEncoder, setTimeout...) the iPhone and Apple TV add.
const base = read("src/lib/addon-formats/shared/base.ts");
const prelude = base.match(/export const BARE_PRELUDE = String\.raw`([\s\S]*?)\n`;/);
if (!prelude) throw new Error("BARE_PRELUDE not found in shared/base.ts");
writeFileSync(join(here, "lib/bare-prelude.js"), header("src/lib/addon-formats/shared/base.ts (BARE_PRELUDE)") + prelude[1] + "\n");

// The Mac's selector engine, which supports the fewest selectors of all the apps.
const sandbox = read("src/lib/manga/plugins/sandbox.ts");
const start = sandbox.indexOf("  function isEl(node)");
const end = sandbox.indexOf("  function neutralize()");
if (start < 0 || end < start) throw new Error("selector engine not found in manga/plugins/sandbox.ts");
writeFileSync(
  join(here, "lib/html-query.js"),
  header("src/lib/manga/plugins/sandbox.ts (selector engine)") +
    "export function makeDocument(tree) {\n" +
    sandbox.slice(start, end) +
    "  return new HDocument(tree);\n}\n",
);

console.log(`Copied the runtime, prelude and selector engine from ${mac}`);
