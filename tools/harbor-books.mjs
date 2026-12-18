#!/usr/bin/env node
// Tries a Harbor book extension on this computer, the way the Harbor apps run it.
//
//   node tools/harbor-books.mjs check <folder>
//   node tools/harbor-books.mjs try <folder> [extension-id] <method> [arguments...] [--set key=value]
//
// Needs Node 18 or newer and nothing else. See docs/book-extensions.md.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { makeDocument } from "./lib/html-query.js";

const LIB = fileURLToPath(new URL("./lib/", import.meta.url));
const RUNTIME = readFileSync(join(LIB, "harbor-ebook-runtime.js"), "utf8");
const PRELUDE = readFileSync(join(LIB, "bare-prelude.js"), "utf8");

// The strictest limits of all the Harbor apps, so what passes here passes everywhere.
const MOST_CODE_BYTES = 2 * 1024 * 1024;
const MOST_ANSWER_BYTES = 8 * 1024 * 1024;
const MOST_PAGE_CHARS = 6 * 1024 * 1024;
const CALL_MS = 45_000;
const BOOK_TYPES = new Set(["ebook", "novel", "book", "books"]);

// ---------- the `harbor` object the apps give an extension ----------

function privateHost(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return h.includes(":");
  const ip = h.split(".").map(Number);
  if (ip.length !== 4 || ip.some((n) => !Number.isInteger(n))) return false;
  const [a, b] = ip;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

const DROPPED_HEADERS = new Set(["cookie", "authorization", "proxy-authorization", "host", "content-length"]);

async function httpCall(url, options = {}, log) {
  let target;
  try {
    target = new URL(String(url));
  } catch {
    throw new Error(`not a web address: ${url}`);
  }
  if (!/^https?:$/.test(target.protocol)) throw new Error(`only http and https are allowed: ${url}`);
  if (privateHost(target.hostname)) throw new Error(`Harbor blocks local and private addresses: ${target.hostname}`);
  const headers = {};
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    if (DROPPED_HEADERS.has(key.toLowerCase())) log(`(header "${key}" is dropped by Harbor)`);
    else headers[key] = String(value);
  }
  const timeout = Math.min(Math.max(Number(options.timeoutMs) || 30_000, 1_000), 45_000);
  const answer = await fetch(target, {
    method: options.method ? String(options.method) : "GET",
    headers,
    body: typeof options.body === "string" ? options.body : undefined,
    redirect: options.redirect === "manual" || options.redirect === "error" ? options.redirect : "follow",
    signal: AbortSignal.timeout(timeout),
  });
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (bytes.length > MOST_ANSWER_BYTES) throw new Error(`the answer is too large (${bytes.length} bytes, Harbor's limit is ${MOST_ANSWER_BYTES})`);
  if (finalUrlIsPrivate(answer.url)) throw new Error("a redirect went to a local address");
  const body = options.responseType === "base64" ? bytes.toString("base64") : bytes.toString("utf8");
  const out = { status: answer.status, ok: answer.ok, headers: Object.fromEntries(answer.headers), body, url: answer.url };
  if (options.responseType === "json") {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return out;
}

function finalUrlIsPrivate(url) {
  try {
    return privateHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

// A forgiving HTML reader that builds the same tree the Mac app hands its selector engine.
const VOID = new Set("area base br col embed hr img input keygen link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title", "noscript", "template", "iframe", "xmp"]);
const DROP = new Set(["script", "style", "noscript", "template", "iframe", "object", "embed", "link", "meta"]);
const CLOSES_P = new Set("address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul".split(" "));
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", laquo: "\u00ab", raquo: "\u00bb", middot: "\u00b7", eacute: "\u00e9", egrave: "\u00e8", agrave: "\u00e0", ccedil: "\u00e7", ouml: "\u00f6", uuml: "\u00fc", auml: "\u00e4", szlig: "\u00df" };

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (whole, name) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function parseTree(html) {
  const root = { t: "#root", a: {}, x: "", c: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<\/\s*([a-zA-Z][\w:-]*)[^>]*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;
  let at = 0;
  let nodes = 0;
  const text = (s) => s && top().c.push({ x: decode(s) });
  for (let m; (m = tag.exec(html)); ) {
    text(html.slice(at, m.index));
    at = tag.lastIndex;
    if (++nodes > 60_000) break;
    if (m[1]) {
      const name = m[1].toLowerCase();
      const i = stack.map((n) => n.t).lastIndexOf(name);
      if (i > 0) stack.length = i;
      continue;
    }
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    const a = {};
    for (const [, key, d, s, bare] of (m[3] ?? "").matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) a[key.toLowerCase()] = decode(d ?? s ?? bare ?? "");
    if (CLOSES_P.has(name) && top().t === "p") stack.pop();
    if (name === "li" && top().t === "li") stack.pop();
    if ((name === "dt" || name === "dd") && (top().t === "dt" || top().t === "dd")) stack.pop();
    if ((name === "td" || name === "th" || name === "tr") && (top().t === "td" || top().t === "th")) stack.pop();
    if (name === "tr" && top().t === "tr") stack.pop();
    if (RAW.has(name)) {
      const close = html.toLowerCase().indexOf(`</${name}`, at);
      const inner = close < 0 ? html.slice(at) : html.slice(at, close);
      at = close < 0 ? html.length : html.indexOf(">", close) + 1 || html.length;
      tag.lastIndex = at;
      if (!DROP.has(name)) top().c.push({ t: name, a, x: "", c: [{ x: decode(inner) }] });
      continue;
    }
    const node = { t: name, a, x: "", c: [] };
    if (!DROP.has(name) && !("hidden" in a)) top().c.push(node);
    if (!VOID.has(name) && !m[4]) stack.push(node);
  }
  text(html.slice(at));
  // The Mac app searches only the page body.
  const find = (n) => {
    if (n.t === "body") return n;
    for (const k of n.c ?? []) {
      const got = k.t && find(k);
      if (got) return got;
    }
    return null;
  };
  return find(root) ?? { t: "body", a: {}, x: "", c: root.c };
}

function makeHarbor(log) {
  return {
    http: (url, options) => httpCall(url, options, log),
    parseHtml: (html) =>
      new Promise((done) => {
        html = String(html);
        if (html.length > MOST_PAGE_CHARS) throw new Error("the page is too large");
        done(makeDocument(parseTree(html)));
      }),
    log: (...args) => log(args.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ")),
    sleep: (ms) => new Promise((done) => setTimeout(done, Math.min(Math.max(Number(ms) || 0, 0), 10_000))),
    register: () => {},
  };
}

// ---------- running an extension ----------

function readFolder(folder) {
  const dir = resolve(folder);
  const listing = join(dir, "index.json");
  if (!existsSync(listing)) throw new Error(`${listing} is missing`);
  const index = JSON.parse(readFileSync(listing, "utf8"));
  const rows = Array.isArray(index.plugins) ? index.plugins : Array.isArray(index.extensions) ? index.extensions : [];
  return { dir, index, rows };
}

function startExtension(dir, row, settings, log) {
  const file = join(dir, row.entry);
  const code = readFileSync(file, "utf8");
  const options = JSON.stringify({ id: row.id, name: row.name, code, settings });
  // The same text composeHarborEbook makes in the apps.
  const script = `${PRELUDE}\n${RUNTIME}\nvar plugin = HarborEbook.start(harbor, ${options});\n`;
  const context = vm.createContext({ harbor: makeHarbor(log) });
  vm.runInContext(script, context, { filename: row.entry, timeout: 10_000 });
  return context.plugin;
}

async function call(plugin, method, args) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => plugin[method](...args)),
      new Promise((_, fail) => (timer = setTimeout(() => fail(new Error(`${method} took longer than ${CALL_MS / 1000}s`)), CALL_MS))),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- commands ----------

const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;

async function check(folder) {
  let failed = 0;
  const ok = (what) => console.log(`${green("✓")} ${what}`);
  const bad = (what) => {
    failed++;
    console.log(`${red("✗")} ${what}`);
  };
  const { dir, index, rows } = readFolder(folder);

  if (BOOK_TYPES.has(String(index.type ?? "").toLowerCase())) ok(`index.json is a book list ("${index.type}")`);
  else bad(`index.json needs "type": "ebook" (it says ${JSON.stringify(index.type)})`);
  if (typeof index.name === "string" && index.name.trim()) ok(`list name: ${index.name}`);
  else bad(`index.json needs a "name"`);
  if (!rows.length) bad(`index.json has no "plugins"`);

  for (const row of rows) {
    console.log(`\n${row.name ?? row.id ?? "(no name)"}`);
    const missing = ["id", "name", "entry"].filter((key) => typeof row[key] !== "string" || !row[key].trim());
    if (missing.length) {
      bad(`missing ${missing.join(", ")}`);
      continue;
    }
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(row.id)) bad(`id "${row.id}" should be lower case letters, numbers, dots and dashes`);
    if (!row.version) bad(`no "version": add one and raise it each time you change the code, or apps won't update`);
    else ok(`id ${row.id}, version ${row.version}`);
    if (row.format && row.format !== "harbor") bad(`"format" must be "harbor" or left out (it says "${row.format}")`);
    const file = join(dir, row.entry);
    if (/^https?:\/\//.test(row.entry)) {
      console.log(dim(`  entry is a full address; checking can only use a file next to index.json`));
      continue;
    }
    if (!existsSync(file)) {
      bad(`${row.entry} is missing`);
      continue;
    }
    if (statSync(file).size > MOST_CODE_BYTES) bad(`${row.entry} is over 2 MB`);

    const log = (line) => console.log(dim(`  log: ${line}`));
    let plugin;
    try {
      plugin = startExtension(dir, row, {}, log);
      ok("starts in Harbor's book runtime");
    } catch (error) {
      bad(`does not start: ${error.message}`);
      continue;
    }
    try {
      const fields = await call(plugin, "settings", []);
      if (fields.length) ok(`settings: ${fields.map((f) => `${f.key} (${f.type})`).join(", ")}`);
    } catch (error) {
      bad(`settings() failed: ${error.message}`);
    }
    let tags = [];
    if (typeof plugin.tags === "function") {
      try {
        tags = await call(plugin, "tags", []);
        if (Array.isArray(tags) && tags.every((t) => t && typeof t.id === "string" && typeof t.name === "string")) ok(`tags: ${tags.length}`);
        else bad("tags() must give [{ id, name }]");
      } catch (error) {
        bad(`tags() failed: ${error.message}`);
      }
    }

    let books = [];
    for (const [method, args] of [
      ["popular", [0]],
      ["search", [row.testQuery ?? index.testQuery ?? "the", 0]],
    ]) {
      try {
        const found = await call(plugin, method, args);
        if (!found.length) {
          console.log(dim(`  ${method} gave no books${method === "popular" ? " (fine if the source has no popular list)" : ""}`));
          continue;
        }
        ok(`${method}: ${found.length} books, first "${found[0].title}"`);
        if (!books.length) books = found;
      } catch (error) {
        bad(`${method} failed: ${error.message}`);
      }
    }
    if (books.length) {
      try {
        const more = await call(plugin, "popular", [books.length]);
        const repeat = more.length && more[0].id === books[0].id;
        if (repeat) bad("popular(offset) gave the first page again: use the offset to page");
        else ok(`next page: ${more.length} books`);
      } catch (error) {
        bad(`popular(${books.length}) failed: ${error.message}`);
      }
    }
    if (!books.length) {
      bad("no books from popular or search, so nothing more can be checked (set \"testQuery\" in index.json to a search that finds something)");
      continue;
    }
    const book = books[0];
    try {
      // A fresh start, as after reopening the app: Harbor fills a missing detail from the list it came
      // from, which would hide a detail method that does not work.
      const detail = await call(startExtension(dir, row, {}, log), "detail", [book.id]);
      if (detail?.title) ok(`detail: "${detail.title}"${detail.author ? ` by ${detail.author}` : ""}`);
      else bad("detail gave nothing");
    } catch (error) {
      bad(`detail failed: ${error.message}`);
    }
    let chapters = [];
    try {
      chapters = await call(plugin, "chapters", [book.id]);
      const volumes = new Set(chapters.map((c) => c.volume).filter((v) => v !== undefined));
      if (chapters.length) ok(`chapters: ${chapters.length}${volumes.size ? ` in ${volumes.size} volumes` : ""}, first "${chapters[0].title ?? chapters[0].chapter ?? chapters[0].id}"`);
      else bad("chapters gave none");
    } catch (error) {
      bad(`chapters failed: ${error.message}`);
    }
    if (chapters.length) {
      try {
        const content = await call(plugin, "content", [chapters[0].id]);
        const words = content.text.split(/\s+/).filter(Boolean).length;
        ok(`content: ${words} words${content.images.length ? `, ${content.images.length} pictures` : ""}`);
        if (words && words < 30 && !content.images.length) console.log(dim(`  that is short: is the right part of the page being read?`));
      } catch (error) {
        bad(`content failed: ${error.message}`);
      }
    }
  }
  console.log(failed ? `\n${red(`${failed} problem${failed === 1 ? "" : "s"}`)}` : `\n${green("Everything works.")}`);
  process.exitCode = failed ? 1 : 0;
}

const METHODS = ["popular", "search", "detail", "chapters", "content", "tags", "settings"];

async function tryOut(folder, rest, settings) {
  const { dir, rows } = readFolder(folder);
  let row = rows.find((r) => r.id === rest[0]);
  if (row) rest = rest.slice(1);
  else if (rows.length === 1) row = rows[0];
  else throw new Error(`name the extension first: ${rows.map((r) => r.id).join(", ")}`);
  const [method, ...args] = rest;
  if (!METHODS.includes(method)) throw new Error(`method must be one of: ${METHODS.join(", ")}`);
  const plugin = startExtension(dir, row, settings, (line) => console.error(dim(`log: ${line}`)));
  if (typeof plugin[method] !== "function") throw new Error(`this extension has no ${method} method`);
  const numbers = { popular: [0], search: [1] }[method] ?? [];
  const given = args.map((a, i) => (numbers.includes(i) && /^\d+$/.test(a) ? Number(a) : a));
  const answer = await call(plugin, method, given);
  if (method === "content") {
    const text = answer.text.length > 3000 ? `${answer.text.slice(0, 3000)}\n${dim(`... (${answer.text.length} characters in all)`)}` : answer.text;
    console.log(text);
    if (answer.images.length) console.log(dim(`\npictures:\n${answer.images.join("\n")}`));
    return;
  }
  console.log(JSON.stringify(answer, null, 2));
}

function usage() {
  console.log(`Try a Harbor book extension on this computer.

  node tools/harbor-books.mjs check <folder>
      Checks index.json and runs each extension the way Harbor does when it is added.

  node tools/harbor-books.mjs try <folder> [extension-id] <method> [arguments...]
      popular [offset]           search <words> [offset]
      detail <book-id>           chapters <book-id>
      content <chapter-id>       tags        settings
      Add --set key=value to try a setting.`);
}

const argv = process.argv.slice(2);
const settings = {};
const plain = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--set") {
    const [key, ...value] = String(argv[++i] ?? "").split("=");
    settings[key] = value.join("=") === "true" ? true : value.join("=") === "false" ? false : value.join("=");
  } else plain.push(argv[i]);
}
const [command, folder, ...rest] = plain;
try {
  if (command === "check" && folder) await check(folder);
  else if (command === "try" && folder) await tryOut(folder, rest, settings);
  else usage();
} catch (error) {
  console.error(red(error.message));
  process.exitCode = 1;
}
