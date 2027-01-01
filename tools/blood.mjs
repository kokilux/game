// Develops and tests the Blood sources in blood/ with the real Blood compiler
// (the compiler published as WebAssembly: @sigmasd/blood-wasm, Blood 0.0.29).
//
//   node tools/blood.mjs check   # type-check every blood/*.blood file
//   node tools/blood.mjs test    # check, then run every test in the REPL
//   node tools/blood.mjs eval "<expr>" ...  # load, then evaluate expressions
//
// The REPL holds one definition per input, so a file is cut into top-level
// definitions first. `namespace` lines are dropped: the REPL has no namespace.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "@sigmasd/blood-wasm/direct";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const bloodDir = join(root, "blood");

const ITEM = /^(pub |priv )?(fn|struct|enum|const|type|trait|impl|service|layer|bundle|test)\b/;

function files() {
  return readdirSync(bloodDir)
    .filter((f) => f.endsWith(".blood"))
    .sort()
    .map((f) => ["src/" + f, readFileSync(join(bloodDir, f), "utf8")]);
}

/**
 * Cuts a Blood file into top-level definitions. Each result is one REPL input:
 * attribute lines are joined onto the item line, doc comments and `pub`/`priv`
 * are dropped (the REPL has neither), and blank lines are removed.
 */
function chunks(src) {
  const lines = src.split("\n").map((l) => l.replace(/\s+$/, ""));
  const isItem = (t) => ITEM.test(t);
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    if (isItem(lines[i].trim())) {
      let s = i;
      while (s > 0 && (lines[s - 1].trim().startsWith("@") || lines[s - 1].trim().startsWith("///"))) s--;
      starts.push(s);
    }
  }
  const out = [];
  for (let k = 0; k < starts.length; k++) {
    const from = starts[k];
    const to = k + 1 < starts.length ? starts[k + 1] : lines.length;
    const body = lines.slice(from, to).filter((l) => !l.trim().startsWith("///") && !l.trim().startsWith("//") && l.trim() !== "");
    const attrs = [];
    const rest = [];
    for (const l of body) {
      const t = l.trim();
      if (rest.length === 0 && t.startsWith("@")) attrs.push(t);
      else rest.push(l);
    }
    if (rest.length === 0) continue;
    let head = rest[0].trim().replace(/^(pub |priv )/, "");
    const text = [...attrs, [head, ...rest.slice(1)].join("\n")].join(" ");
    out.push([text, head]);
  }
  return out;
}

const title = (chunk) => {
  const m = /^(?:pub |priv )?(?:fn|struct|enum|const|type|trait|impl|service|layer|bundle|test)\s+([A-Za-z0-9_."]+)/.exec(chunk);
  return m ? m[1] : chunk.slice(0, 40);
};

const cmd = process.argv[2] ?? "check";
const all = files();
const texts = Object.fromEntries(all);

if (cmd === "check" || cmd === "test" || cmd === "eval") {
  const blood = await load();
  const rep = await blood.check(texts);
  if (!rep.ok) console.log(rep.text);
  if (!rep.ok) {
    console.log(rep.text);
    process.exit(1);
  }
  console.log(`check: ${all.length} file(s) accepted by Blood 0.0.29`);
  if (cmd === "check") process.exit(0);

  // Feed every definition. The REPL resolves names in order, so a definition
  // that names a later one is retried after the rest have loaded.
  let pending = [];
  for (const [path, src] of all) {
    for (const [chunk, head] of chunks(src)) {
      if (/^test\b/.test(head)) continue;
      pending.push([path, chunk, head]);
    }
  }
  let fed = 0;
  while (pending.length) {
    const next = [];
    let last = null;
    for (const [path, chunk, head] of pending) {
      const r = await blood.evaluate(chunk);
      if (["defined", "quiet", "type", "code", "value", "pass", "says"].includes(r.kind)) {
        fed++;
      } else if (r.kind === "unbound_name" || /unbound/.test(String(r.text))) {
        next.push([path, chunk, head]);
        last = r;
      } else {
        console.log(`\n[load] ${path}: ${head.slice(0, 60)}\n  ${r.kind}: ${String(r.text).split("\n").slice(0, 4).join("\n  ")}`);
        process.exit(1);
      }
    }
    if (next.length === pending.length) {
      console.log(`\n[load] ${next.length} definition(s) cannot resolve; first: ${next[0][2].slice(0, 60)}\n  ${String(last?.text ?? "").split("\n").slice(0, 3).join("\n  ")}`);
      process.exit(1);
    }
    pending = next;
  }
  console.log(`repl: ${fed} definition(s) loaded`);
  if (cmd === "eval") {
    for (const expr of process.argv.slice(3)) {
      const r = await blood.evaluate(expr);
      console.log(`${expr} => ${r.kind} ${r.text ?? ""}`);
    }
    process.exit(0);
  }
  let pass = 0;
  const fails = [];
  for (const [path, src] of all) {
    for (const [chunk] of chunks(src)) {
      if (!/^test\b/.test(chunk.trim())) continue;
      const r = await blood.evaluate(chunk);
      const name = title(chunk);
      if (r.kind === "pass") {
        pass++;
      } else {
        fails.push([path, name, r]);
      }
    }
  }
  for (const [path, name, r] of fails) {
    console.log(`\n[fail] ${path} ${name}: ${r.kind}`);
    console.log("  " + String(r.text).split("\n").slice(0, 8).join("\n  "));
  }
  console.log(`\ntests: ${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
}

console.log(`unknown command: ${cmd}`);
process.exit(2);
