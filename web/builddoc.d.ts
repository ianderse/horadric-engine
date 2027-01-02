export const FORMAT: string;
export const CURRENT_VERSION: number;
export const MAX_IMPORT_BYTES: number;
export const MAX_HISTORY: number;
export const SLOTS: string[];
export interface Draft {
  class: string; level: number; difficulty: string; questsDone: boolean;
  spareStats: string; roll: string; objective: string;
  constraints: Record<string, number>;
  equipment: Record<string, { id: string; base: string; filler?: string; fillers?: (string | null)[]; rolls?: Record<string, number> }>;
  locks: string[]; ranks: Record<string, number>; keep: Record<string, number>;
  skill?: string; monster?: string; enemyResist?: Record<string, number>;
  sundered?: boolean; versus?: string; extraStats?: Record<string, number>;
  timing?: Record<string, unknown>; inventory?: Record<string, unknown>;
  ownership?: "unrestricted" | "private" | "stash"; stashRevision?: number;
  monsterId?: string; target?: Record<string, unknown>; recovery?: Record<string, unknown>;
  charms?: Record<string, unknown>; mercenary?: Record<string, unknown>;
  questRewards?: { mode: "explicit" | "unresolved"; earned?: Partial<Record<string, string[]>>; note?: string };
}
export interface Document {
  format: string; version: number; name: string; dataRevision?: string; draft: Draft;
}
export interface ParsedDocument { name: string; version: number; dataRevision?: string; draft: Draft; }
export interface Record {
  id: string; name: string; revision: number; updatedAt: number; document: Document;
}
export function validateDraft(input: unknown): Draft;
export function expandLegacyEquipment(draft: Draft, socketCounts?: Record<string, number>): Draft;
export function serializeDocument(name: string, draft: Draft, dataRevision?: string): Document;
export function parseDocument(text: string): ParsedDocument;
export function importDocument(text: string): ParsedDocument;
export function newRecordId(): string;
export function newRecord(name: string, draft: Draft, dataRevision?: string): Record;
export function isUntitled(record: Record): boolean;
export function displayName(record: Record): string;
