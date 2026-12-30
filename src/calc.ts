/** Evaluates the skill formulas stored in skills.json, with the game's integer division. */
export interface Ctx {
  /** bare token such as lvl, blvl, par8, ln12, dm34, enma */
  tok(name: string): number;
  skill(name: string, tok: string): number;
  stat(name: string): number;
}
type Fn = (c: Ctx) => number;
const cache = new Map<string, Fn>();

export function compile(src: string | undefined): Fn {
  const s = (src ?? "").replace(/^\s*"|"\s*$/g, "").trim();
  if (!s) return () => 0;
  let f = cache.get(s);
  if (!f) { f = parse(s); cache.set(s, f); }
  return f;
}

function parse(src: string): Fn {
  const toks = src.match(/'[^']*'|\d+|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||[-+*/%()?:<>,.]/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const eat = (t: string) => { if (toks[i] !== t) throw new Error(`Formula "${src}": expected ${t}, got ${toks[i]}`); i++; };
  const ternary = (): Fn => {
    const c = binary(0);
    if (peek() !== "?") return c;
    i++; const a = ternary(); eat(":"); const b = ternary();
    return (x) => (c(x) ? a(x) : b(x));
  };
  const LEVELS = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];
  const OPS: Record<string, (a: number, b: number) => number> = {
    "||": (a, b) => +(!!a || !!b), "&&": (a, b) => +(!!a && !!b), "==": (a, b) => +(a === b), "!=": (a, b) => +(a !== b),
    "<": (a, b) => +(a < b), ">": (a, b) => +(a > b), "<=": (a, b) => +(a <= b), ">=": (a, b) => +(a >= b),
    "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b,
    "/": (a, b) => (b ? Math.trunc(a / b) : 0), "%": (a, b) => (b ? a % b : 0),
  };
  const binary = (l: number): Fn => {
    if (l === LEVELS.length) return unary();
    let a = binary(l + 1);
    while (LEVELS[l].includes(peek()!)) {
      const op = OPS[toks[i++]!], x = a, y = binary(l + 1);
      a = (c) => op(x(c), y(c));
    }
    return a;
  };
  const unary = (): Fn => { if (peek() === "-") { i++; const u = unary(); return (c) => -u(c); } if (peek() === "+") { i++; return unary(); } return atom(); };
  const atom = (): Fn => {
    const t = toks[i++];
    if (t === undefined) throw new Error(`Formula "${src}" ended early`);
    if (t === "(") { const e = ternary(); eat(")"); return e; }
    if (/^\d/.test(t)) { const n = +t; return () => n; }
    if (t === "min" || t === "max") {
      eat("("); const a = ternary(); eat(","); const b = ternary(); eat(")");
      return t === "min" ? (c) => Math.min(a(c), b(c)) : (c) => Math.max(a(c), b(c));
    }
    if (t === "skill" || t === "stat") {
      eat("("); const n = toks[i++]!.replace(/'/g, ""); eat("."); const k = toks[i++]!; eat(")");
      return t === "skill" ? (c) => c.skill(n, k) : (c) => c.stat(n);
    }
    if (/^[A-Za-z_]/.test(t) && peek() !== "(") return (c) => c.tok(t);
    throw new Error(`Formula "${src}": unsupported ${t}`);
  };
  const e = ternary();
  if (i !== toks.length) throw new Error(`Formula "${src}": trailing ${toks[i]}`);
  return e;
}
