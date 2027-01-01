import type { Draft } from "./builddoc.js";
export const SHARE_FORMAT: string;
export const SHARE_VERSION: number;
export const MIN_SUPPORTED_VERSION: number;
export const MAX_LINK_BYTES: number;
export const MAX_DECODED_BYTES: number;
export const MAX_CHARMS: number;
export const CHARM_REF_PREFIX: string;
export const HOST_ALLOWANCE_BYTES: number;
export interface SharePayload { format: string; version: number; label?: string; dataRevision?: string; draft: Draft; }
export interface ShareSizes { jsonBytes: number; fileBytes: number; linkBytes: number; linkFits: boolean; fileFits: boolean; }
export interface SharePreview extends ShareSizes {
  payload: SharePayload; included: string[]; excluded: string[]; dropped: string[];
  ownershipRemoved: boolean; legacy: boolean;
}
export interface DecodedShare {
  label?: string; dataRevision?: string; version: number; legacy: boolean; notes: string[]; draft: Draft;
}
export function projectForShare(draft: Draft, options?: { label?: string; dataRevision?: string }): SharePayload;
export function shareOmissions(draft: Draft): string[];
export function sharePreview(draft: Draft, options?: { label?: string; dataRevision?: string }): SharePreview;
export function shareSizes(payload: SharePayload): ShareSizes;
export function encodeShare(payload: SharePayload): string;
export function decodeShare(text: string): DecodedShare;
export function shareFileText(payload: SharePayload): string;
