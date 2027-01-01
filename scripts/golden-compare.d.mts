export function compareDecodedToGolden(decoded: unknown, golden: unknown): string[];
export function firstPropertyMismatch(
  decoded: unknown,
  golden: unknown,
): { statId: number; goldenValue: number; startBit: number } | null;
