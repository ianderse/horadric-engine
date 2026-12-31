import type { Draft } from "./builddoc.js";
export const SHARE_FORMAT: string;
export const SHARE_VERSION: number;
export const MAX_LINK_BYTES: number;
export const MAX_DECODED_BYTES: number;
export interface SharePayload { format: string; version: number; label?: string; dataRevision?: string; draft: Draft; }
export function projectForShare(draft: Draft, options?: { label?: string; dataRevision?: string }): SharePayload;
export function sharePreview(draft: Draft): { included: string[]; excluded: string[]; ownershipRemoved: boolean };
export function encodeShare(payload: SharePayload): string;
export function decodeShare(text: string): { label?: string; dataRevision?: string; draft: Draft };
export function shareFileText(payload: SharePayload): string;
