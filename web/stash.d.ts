export const STASH_FORMAT: string;
export const STASH_VERSION: number;
export const MAX_STASH_BYTES: number;
export interface StashCopy {
  id: string; kind: "item" | "runeword" | "charm"; name: string; base?: string;
  /** Table charm base (cm1, cm2, cm3, cs1…), present on charm copies only. */
  code?: string;
  rolls?: Record<string, number>; fillers?: (string | null)[]; mods?: Record<string, unknown>[];
}
/** Editor patch: null clears an optional field, undefined leaves it alone. */
export interface StashCopyPatch {
  id?: string; kind?: StashCopy["kind"]; name?: string; code?: string;
  base?: string | null; rolls?: Record<string, number> | null;
  fillers?: (string | null)[] | null; mods?: Record<string, unknown>[] | null;
}
export interface Stash {
  format: string; version: number; revision: number; updatedAt: number;
  copies: StashCopy[]; runes: Record<string, number>;
  bases: { code: string; sockets: number; count: number }[];
}
export function emptyStash(): Stash;
export function newCopyId(): string;
export function validateCopy(input: unknown, path?: string): StashCopy;
export function validateStash(input: unknown): Stash;
export function serializeStash(stash: Stash): Stash;
export function parseStash(text: string): Stash;
export function importStash(text: string): Stash;
export function addCopy(stash: Stash, copy: Partial<StashCopy> & { name: string; kind: StashCopy["kind"] }): Stash;
export function updateCopy(stash: Stash, id: string, patch: StashCopyPatch): Stash;
export function removeCopy(stash: Stash, id: string): Stash;
export function setRuneCount(stash: Stash, rune: string, count: number): Stash;
export function setBaseCount(stash: Stash, code: string, sockets: number, count: number): Stash;
export interface StashDiff {
  identical: boolean;
  copyCount: { from: number; to: number };
  added: StashCopy[];
  removed: StashCopy[];
  changed: { id: string; name: string; from: StashCopy; to: StashCopy; fields: string[] }[];
  runes: { rune: string; from: number; to: number; delta: number }[];
  bases: { code: string; sockets: number; from: number; to: number; delta: number }[];
}
export function inventoryFromStash(stash: Stash): Record<string, unknown>;
export function stashDiff(before: unknown, after: unknown): StashDiff;
export function craftShortage(stash: Stash, recipeRunes: string[], reserved?: Record<string, number>): { rune: string; missing: number }[];
export function hasFinishedWord(stash: Stash, name: string, base?: string): boolean;
