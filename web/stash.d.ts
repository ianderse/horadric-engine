export const STASH_FORMAT: string;
export const STASH_VERSION: number;
export const MAX_STASH_BYTES: number;
export interface StashCopy {
  id: string; kind: "item" | "runeword" | "charm"; name: string; base?: string;
  rolls?: Record<string, number>; fillers?: (string | null)[]; mods?: Record<string, unknown>[];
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
export function updateCopy(stash: Stash, id: string, patch: Partial<StashCopy>): Stash;
export function removeCopy(stash: Stash, id: string): Stash;
export function setRuneCount(stash: Stash, rune: string, count: number): Stash;
export function setBaseCount(stash: Stash, code: string, sockets: number, count: number): Stash;
export function inventoryFromStash(stash: Stash): Record<string, unknown>;
export function craftShortage(stash: Stash, recipeRunes: string[], reserved?: Record<string, number>): { rune: string; missing: number }[];
export function hasFinishedWord(stash: Stash, name: string, base?: string): boolean;
