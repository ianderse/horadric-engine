// Reviewed offline import commit. Consumes an ImportPlan (from
// src/offline-import.ts) and writes the new build, any selected stash copies
// and a local receipt in one atomic backend transaction. The receipt lives
// in the meta store, never in the build document, so shared builds carry no
// private import metadata. A repeated confirmation reuses the plan's
// operationId and returns the prior result instead of duplicating anything.
import { newRecord } from "./builddoc.js";
import { addCopy, emptyStash, validateStash } from "./stash.js";

const receiptKey = (operationId) => `import-receipt:${operationId}`;

/** Nothing is staged yet, so cancelling is a no-op by construction. */
export function cancelImport() {
  return { status: "cancelled" };
}

/**
 * Commit a reviewed plan. Returns { status: "created", record } or
 * { status: "duplicate", recordId } when this operation already landed.
 * Throws on revision conflicts and storage failures, leaving prior state
 * untouched (the backend applies the whole transaction or none of it).
 */
export async function commitImport(library, plan, { name, dataRevision, stashRevision } = {}) {
  if (!plan.draft) throw new Error(`Import is unresolved: ${plan.report.unresolved ?? "no draft was produced."}`);
  const prior = await library.backend.get("meta", receiptKey(plan.operationId));
  if (prior) return { status: "duplicate", recordId: prior.recordId };

  const record = newRecord(name ?? plan.report.name, plan.draft, dataRevision);
  const ops = [{ op: "put", store: "builds", value: record, expectAbsent: true }];
  if (plan.stashAdditions.length) {
    const current = await library.loadStash();
    let stash = current ?? emptyStash();
    for (const addition of plan.stashAdditions) stash = addCopy(stash, addition);
    validateStash(stash);
    const expected = stashRevision ?? current?.revision ?? 0;
    const next = { ...stash, revision: expected + 1, updatedAt: Date.now() };
    const op = { op: "put", store: "stash", value: { key: "stash", ...next } };
    if (expected === 0) op.expectAbsent = true; else op.expectRevision = expected;
    ops.push(op);
  }
  ops.push({
    op: "put", store: "meta", expectAbsent: true,
    value: {
      key: receiptKey(plan.operationId), operationId: plan.operationId,
      recordId: record.id, name: record.name, updatedAt: Date.now(),
    },
  });
  try {
    await library.backend.transact(ops);
  } catch (e) {
    // A racing duplicate may have landed the receipt first: report it
    // instead of writing a second build.
    if (e?.name === "AlreadyExists") {
      const landed = await library.backend.get("meta", receiptKey(plan.operationId));
      if (landed) return { status: "duplicate", recordId: landed.recordId };
    }
    throw e;
  }
  return { status: "created", record };
}
