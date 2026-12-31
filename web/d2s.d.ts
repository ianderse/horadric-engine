export const MAX_D2S_BYTES: number;
export const D2S_SIGNATURE: string;
export const KNOWN_HEADER_VERSIONS: number[];
export const SUPPORTED_PROFILES: Record<number, string>;
export function inspectHeader(bytes: Uint8Array): { version: number; declaredSize: number };
export function scanSections(bytes: Uint8Array): { version: number; sections: { tag: string; offset: number; size: number }[] };
export function decodeD2s(bytes: Uint8Array): never;
