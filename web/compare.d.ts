export interface CompareSide {
  draft: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  error?: string | null;
}
export interface CompareRow {
  section: string; label: string; a: unknown; b: unknown;
  delta: number | null; pct: number | null;
  unit: "number" | "pp" | "pct" | "text";
  changed: boolean; comparable: boolean; reason?: string; exact?: boolean;
}
export function assumptionsMatch(a: Record<string, unknown>, b: Record<string, unknown>): boolean;
export function damageComparable(a: Record<string, unknown>, b: Record<string, unknown>): boolean;
export function buildComparison(
  a: CompareSide, b: CompareSide,
  options?: { gearLabels?: Record<string, (eq: Record<string, unknown>) => string>; diffOnly?: boolean },
): { comparable: boolean; rows: CompareRow[]; errors: { a: string | null; b: string | null } };
export function comparisonTarget(draft: Record<string, unknown>): Record<string, unknown>;
export function unroundedDps(side: CompareSide): number | null;
