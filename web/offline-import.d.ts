import type { ImportPlan } from "../src/offline-import.js";
export function cancelImport(): { status: "cancelled" };
export function commitImport(
  library: any,
  plan: ImportPlan,
  options?: { name?: string; dataRevision?: string; stashRevision?: number },
): Promise<{ status: "created"; record: any } | { status: "duplicate"; recordId: string }>;
