import type { Record } from "./builddoc.js";

export class ConflictError extends Error {
  id: string; expected: number; actual?: number;
  constructor(id: string, expected: number, actual?: number);
}
export interface StorageOp {
  op: "put" | "del"; store: string;
  value?: Record<string, unknown>; key?: string;
}
export interface Backend {
  get(store: string, key: string): Promise<Record<string, unknown> | undefined>;
  all(store: string): Promise<Record<string, unknown>[]>;
  transact(ops: StorageOp[]): Promise<void>;
}
export class MemoryBackend implements Backend {
  delayMs: number; failNext: boolean;
  get(store: string, key: string): Promise<Record<string, unknown> | undefined>;
  all(store: string): Promise<Record<string, unknown>[]>;
  transact(ops: StorageOp[]): Promise<void>;
}
export function indexedDBBackend(dbName?: string, version?: number): Backend;
export class Library {
  constructor(backend: Backend, options?: { now?: () => number });
  backend: Backend;
  list(): Promise<Record[]>;
  load(id: string): Promise<Record | undefined>;
  activePointer(): Promise<Record<string, unknown> | undefined>;
  create(record: Record): Promise<Record>;
  save(record: Record, expectedRevision: number): Promise<Record>;
  saveActive(record: Record, expectedRevision: number): Promise<Record>;
  activate(id: string): Promise<Record>;
  remove(id: string): Promise<void>;
  loadStash(): Promise<Record<string, unknown> | undefined>;
  saveStash(stash: Record<string, unknown>, expectedRevision: number): Promise<Record<string, unknown>>;
  allNamed(store: string): Promise<Record<string, unknown>[]>;
  putNamed(store: string, value: Record<string, unknown>, expectedRevision?: number): Promise<Record<string, unknown>>;
  removeNamed(store: string, key: string): Promise<void>;
  loadActive(): Promise<Record | null>;
  seeded(): Promise<boolean>;
  markSeeded(): Promise<void>;
}
