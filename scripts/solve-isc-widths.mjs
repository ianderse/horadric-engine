/** Solve effective ItemStatCost (Save Bits, Save Add) from the fixtures.
 *
 *  The vendored data/source/tables/itemstatcost.json disagrees with the
 *  game build that produced the upstream fixtures on some stats (for
 *  example stat 78 item_attackertakesdamage: table says 16 bits, the
 *  bytes carry 7; stat 76 item_maxhp_percent: table says 8 bits and
 *  Save Add 100, the bytes carry 6 bits and Save Add 10). The upstream
 *  parser loads its widths from the game's CASC archive, so its
 *  goldens decode correctly; ours must not silently use the wrong
 *  encoding either.
 *
 *  Method: for each fixture, take the FIRST golden value mismatch in
 *  stream order (a wrong width drifts every later field, so the
 *  earliest mismatch is the suspect). Group suspects by stat id.
 *  A candidate width is correct only if the implied Save Add
 *  (raw - golden value) is identical across every occurrence and the
 *  following 9 bits are a stat id or terminator at every occurrence.
 *  Accepted corrections go to test/fixtures/d2s/isc-overrides.json,
 *  which scripts/gen-item-layout.mjs applies when regenerating
 *  web/item-layout.js. Landing proves alignment; the golden diff
 *  proves the decoded values.
 *
 *  Usage: node scripts/solve-isc-widths.mjs
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { ISC } from "../web/item-layout.js";
import { decodeCharacter } from "../web/d2s-items.js";
import { compareDecodedToGolden, firstPropertyMismatch } from "./golden-compare.mjs";

const realDir = "test/fixtures/d2s/real";
const overridesPath = "test/fixtures/d2s/isc-overrides.json";
const overrides = existsSync(overridesPath)
  ? JSON.parse(readFileSync(overridesPath, "utf8"))
  : {};
for (const [id, pair] of Object.entries(overrides)) {
  ISC[id].saveBits = pair[0];
  ISC[id].saveAdd = pair[1];
}

const readBits = (bytes, pos, width) =>
  Array.from({ length: width }, (_, i) => (bytes[(pos + i) >> 3] >> ((pos + i) & 7)) & 1)
    .reduce((value, bit, i) => value + bit * 2 ** i, 0);

function evaluate(bytes, name) {
  const trace = [];
  const decoded = decodeCharacter(bytes, trace);
  const goldenPath = `test/fixtures/d2s/golden/${name.replace(/\.d2s$/, ".json")}`;
  if (!existsSync(goldenPath)) return { problems: 0, countDelta: 0, decoded, trace };
  const golden = JSON.parse(readFileSync(goldenPath, "utf8"));
  return {
    problems: compareDecodedToGolden(decoded, golden).length,
    countDelta: Math.abs(decoded.items.length - golden.items.length),
    decoded, golden, trace,
  };
}

const allNames = readdirSync(realDir).filter((n) => n.endsWith(".d2s")).sort();
// Collect the first mismatch per fixture, grouped by stat id. Re-collected
// every pass: fixing one stat moves the first mismatch forward.
function collectSuspects() {
  const suspects = new Map(); // statId -> [{ name, bytes, valueBit, goldenValue }]
  for (const name of allNames) {
    const bytes = new Uint8Array(readFileSync(`${realDir}/${name}`));
    let result;
    try { result = evaluate(bytes, name); } catch { continue; }
    if (result.problems === 0) continue;
    const hit = firstPropertyMismatch(result.decoded, result.golden);
    if (!hit) continue;
    const entry = result.trace.find(
      (t) => t.itemStartBit === hit.startBit && t.statId === hit.statId && t.raw - ISC[hit.statId].saveAdd !== hit.goldenValue,
    );
    if (!entry) continue;
    if (!suspects.has(hit.statId)) suspects.set(hit.statId, []);
    suspects.get(hit.statId).push({ name, bytes, valueBit: entry.valueBit, goldenValue: hit.goldenValue });
  }
  return suspects;
}
const isClean = (name) => {
  try { return evaluate(new Uint8Array(readFileSync(`${realDir}/${name}`)), name).problems === 0; }
  catch { return false; }
};
let changed = true;
while (changed) {
  changed = false;
  for (const [statId, occurrences] of collectSuspects()) {
    if (overrides[statId]) continue;
    const candidates = [];
    for (let width = 1; width <= 24; width++) {
      const saveAdds = new Set(occurrences.map((o) => readBits(o.bytes, o.valueBit, width) - o.goldenValue));
      if (saveAdds.size !== 1) continue;
      const [saveAdd] = [...saveAdds];
      if (saveAdd < 0 || saveAdd > 512) continue;
      if (!occurrences.every((o) => {
        const next = readBits(o.bytes, o.valueBit + width, 9);
        return next === 0x1ff || next in ISC;
      })) continue;
      candidates.push([width, saveAdd]);
    }
    if (!candidates.length) continue;
    // Several widths can be locally consistent (leading zero bits). Pick
    // the one that makes the most fixtures clean overall; a candidate
    // that breaks a currently-clean fixture is disqualified.
    const cleanBefore = allNames.filter(isClean);
    const original = [ISC[statId].saveBits, ISC[statId].saveAdd];
    let best = null;
    for (const [width, saveAdd] of candidates) {
      ISC[statId].saveBits = width;
      ISC[statId].saveAdd = saveAdd;
      if (!cleanBefore.every(isClean)) continue;
      const cleanCount = allNames.filter(isClean).length;
      if (!best || cleanCount > best.cleanCount) best = { width, saveAdd, cleanCount };
    }
    ISC[statId].saveBits = original[0];
    ISC[statId].saveAdd = original[1];
    if (best) {
      ISC[statId].saveBits = best.width;
      ISC[statId].saveAdd = best.saveAdd;
      overrides[statId] = [best.width, best.saveAdd];
      console.log(`stat ${statId} (${ISC[statId].name}): ${original[0]}/${original[1]} -> ${best.width}/${best.saveAdd} (${occurrences.length} occurrences, ${best.cleanCount} fixtures clean)`);
      changed = true;
    }
  }
}

const unsolved = [];
for (const name of readdirSync(realDir).filter((n) => n.endsWith(".d2s")).sort()) {
  try {
    if (evaluate(new Uint8Array(readFileSync(`${realDir}/${name}`)), name).problems > 0) unsolved.push(name);
  } catch { unsolved.push(name); }
}
writeFileSync(overridesPath, JSON.stringify(overrides, null, 2) + "\n");
console.log(`overrides: ${Object.keys(overrides).length}; unsolved fixtures: ${unsolved.length}`);
for (const name of unsolved) console.log("  UNSOLVED:", name);
process.exit(unsolved.length ? 1 : 0);
