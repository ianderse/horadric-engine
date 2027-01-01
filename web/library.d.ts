export class ConflictError extends Error {
  id: string;
  expected: number;
  actual: unknown;
}
export class MemoryBackend {
  stores: Record<string, Map<string, any>>;
  delayMs: number;
  failNext: boolean;
  get(store: string, key: string): Promise<any>;
  all(store: string): Promise<any[]>;
  transact(ops: any[]): Promise<void>;
}
export function indexedDBBackend(dbName?: string, version?: number): any;
export class Library {
  constructor(backend: any, options?: { now?: () => number });
  backend: any;
  list(): Promise<any[]>;
  load(id: string): Promise<any>;
  activePointer(): Promise<any>;
  create(record: any): Promise<any>;
  save(record: any, expectedRevision: number): Promise<any>;
  saveActive(record: any, expectedRevision: number): Promise<any>;
  activate(id: string): Promise<any>;
  remove(id: string): Promise<void>;
  loadActive(): Promise<any>;
  loadStash(): Promise<any>;
  saveStash(stash: any, expectedRevision: number): Promise<any>;
  allNamed(store: string): Promise<any[]>;
  putNamed(store: string, value: any, expectedRevision?: number): Promise<any>;
  removeNamed(store: string, key: string): Promise<void>;
  seeded(): Promise<boolean>;
  markSeeded(): Promise<void>;
}
