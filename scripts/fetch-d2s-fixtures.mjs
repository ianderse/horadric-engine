/** Fetch the real save fixtures named by test/fixtures/d2s/MANIFEST.json.
 *
 *  The fixture bytes stay out of this repository: they are third-party saves
 *  from an MIT project, fetched here into gitignored storage at the exact
 *  upstream revision the manifest was reviewed against, and every file is
 *  hash-checked. Nothing is uploaded or sent anywhere; the clone stays local.
 *
 *  Usage: npm run fetch-fixtures
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixtureDir = join(root, "test/fixtures/d2s");
const realDir = join(fixtureDir, "real");
const upstreamDir = join(fixtureDir, ".upstream");
const manifest = JSON.parse(readFileSync(join(fixtureDir, "MANIFEST.json"), "utf8"));
const { url, revision } = manifest.upstream;

const git = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Check out exactly the reviewed revision. A shallow fetch by SHA is preferred;
 *  if the server refuses it, fall back to the default branch and refuse to
 *  continue unless its tip IS that revision -- never test against a floating
 *  set of somebody else's fixes. */
function checkoutUpstream() {
  mkdirSync(upstreamDir, { recursive: true });
  git(["init", "--quiet"], upstreamDir);
  try { git(["remote", "remove", "origin"], upstreamDir); } catch { /* first run */ }
  git(["remote", "add", "origin", url], upstreamDir);
  try {
    git(["fetch", "--quiet", "--depth", "1", "origin", revision], upstreamDir);
    git(["checkout", "--quiet", "--detach", "FETCH_HEAD"], upstreamDir);
  } catch {
    rmSync(upstreamDir, { recursive: true, force: true });
    mkdirSync(upstreamDir, { recursive: true });
    git(["init", "--quiet"], upstreamDir);
    git(["remote", "add", "origin", url], upstreamDir);
    git(["fetch", "--quiet", "--depth", "1", "origin"], upstreamDir);
    git(["checkout", "--quiet", "--detach", "FETCH_HEAD"], upstreamDir);
    const tip = git(["rev-parse", "HEAD"], upstreamDir);
    if (tip !== revision) {
      throw new Error(
        `upstream moved: ${url} tip is ${tip} but the manifest was reviewed at ${revision}.\n` +
        "Review the upstream changes, re-hash the fixtures and update MANIFEST.json; do not test against unreviewed bytes.",
      );
    }
  }
  const head = git(["rev-parse", "HEAD"], upstreamDir);
  if (head !== revision) throw new Error(`checked out ${head}, expected ${revision}`);
  return head;
}

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

const head = checkoutUpstream();
mkdirSync(realDir, { recursive: true });
let copied = 0, verified = 0;
for (const fixture of manifest.fixtures) {
  const source = join(upstreamDir, fixture.upstreamPath);
  const target = join(realDir, fixture.name);
  if (!existsSync(source)) throw new Error(`manifest names ${fixture.upstreamPath}, upstream has no such file`);
  const bytes = sha256(source);
  if (bytes !== fixture.sha256) {
    throw new Error(`${fixture.name}: upstream sha256 is ${bytes}, manifest says ${fixture.sha256}. Refusing to install.`);
  }
  if (existsSync(target) && sha256(target) === bytes) { verified++; continue; }
  copyFileSync(source, target);
  if (sha256(target) !== bytes) throw new Error(`${fixture.name}: copy verification failed`);
  copied++;
}
// Golden parse snapshots: the independent oracle for decoded values.
// tests/golden/d2s_parse/<TC>/<Char>.json corresponds to
// tests/cases/<TC>/<Char>.d2s; they are fetched, never committed.
const goldenDir = join(fixtureDir, "golden");
let goldens = 0;
for (const fixture of manifest.fixtures.filter((f) => f.kind === "character")) {
  const goldenSource = join(upstreamDir, fixture.upstreamPath.replace("tests/cases/", "tests/golden/d2s_parse/").replace(/\.d2s$/, ".json"));
  if (!existsSync(goldenSource)) continue;
  const target = join(goldenDir, fixture.name.replace(/\.d2s$/, ".json"));
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target) || sha256(target) !== sha256(goldenSource)) copyFileSync(goldenSource, target);
  goldens++;
}
console.log(`${manifest.upstream.name} @ ${head.slice(0, 7)}: ${copied} fixture(s) copied, ${verified} already in place, ${manifest.fixtures.length} total in ${dirname(realDir).replace(root, "")}/real/ (${goldens} goldens)`);
console.log("Table profile for version 105:", manifest.tableProfile.id, "-- run `npm run fetch-data` if data/ is missing or at another revision.");
