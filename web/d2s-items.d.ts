export class BitReader {
  constructor(bytes: Uint8Array, byteOffset?: number);
  bit: number;
  bytes: Uint8Array;
  readonly bytePos: number;
  readonly bitsRemaining: number;
  read(width: number): number;
  readAt(position: number, width: number): number;
  seek(bit: number): void;
  skipToByteBoundary(): void;
  peekBytes(count: number): string;
}
export interface DecodedItem {
  startBit: number;
  endBit: number;
  code: string;
  flags: Record<string, unknown>;
  socketChildren: DecodedItem[];
  [key: string]: unknown;
}
export interface DecodedCharacter {
  header: { version: number; name: string; classId: number; className: string; level: number; progression: number; statusByte: number; isHardcore: boolean };
  stats: Record<number, number>;
  skills: Record<number, number> | null;
  skillsDecodable: boolean;
  items: DecodedItem[];
  heroCount: number;
  corpseItems: DecodedItem[];
  mercItems: DecodedItem[];
  endBit: number;
}
export function decodeItem(reader: BitReader, trace?: unknown[]): DecodedItem;
export function decodeItemList(reader: BitReader, trace?: unknown[]): { items: DecodedItem[]; count: number; endBit: number };
export function decodeCharacter(bytes: Uint8Array, trace?: unknown[]): DecodedCharacter;
