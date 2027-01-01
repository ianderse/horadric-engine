// Reviewed offline import commit. Consumes an ImportPlan (from
// src/offline-import.ts) and writes the new build, any selected stash copies
// and a local receipt in one atomic backend transaction. The receipt lives
// in the meta store, never in the build document, so shared builds carry no
// private import metadata. A repeated confirmation reuses the plan's
// operationId and returns the prior result instead of duplicating anything.
import { newRecord } from "./builddoc.js";
import { addCopy, emptyStash, validateStash } from "./stash.js";

const receiptKey = (operationId) => `import-receipt:${operationId}`;
// Concurrent confirmations of one operation share a single attempt in this
// process; across processes the receipt check below decides.
const inflight = new Map();

/** Nothing is staged yet, so cancelling is a no-op by construction. */
export function cancelImport() {
  return { status: "cancelled" };
}

/**
 * Commit a reviewed plan. Returns { status: "created", record } or
 * { status: "duplicate", recordId } when this operation already landed.
 * Build, stash additions, receipt and the active-build pointer land in one
 * atomic backend transaction. Throws on revision conflicts and storage
 * failures, leaving prior state untouched.
 */
export function commitImport(library, plan, options = {}) {
  const pending = inflight.get(plan.operationId);
  if (pending) return pending;
  const attempt = commitImportOnce(library, plan, options);
  inflight.set(plan.operationId, attempt);
  attempt.then(() => inflight.delete(plan.operationId), () => inflight.delete(plan.operationId));
  return attempt;
}

async function commitImportOnce(library, plan, { name, dataRevision, stashRevision } = {}) {
  if (!plan.draft) throw new Error(`Import is unresolved: ${plan.report.unresolved ?? "no draft was produced."}`);
  const prior = await library.backend.get("meta", receiptKey(plan.operationId));
  if (prior) return { status: "duplicate", recordId: prior.recordId };

  const record = newRecord(name ?? plan.report.name, plan.draft, dataRevision);
  const ops = [{ op: "put", store: "builds", value: record, expectAbsent: true }];
  if (plan.stashAdditions.length) {
    const current = await library.loadStash();
    let stash = current ?? emptyStash();
    // A possession already transferred (same stash id from a changed save)
    // is skipped, not duplicated and not a reason to fail the import.
    const held = new Set(stash.copies.map((c) => c.id));
    for (const addition of plan.stashAdditions) {
      if (held.has(addition.id)) continue;
      stash = addCopy(stash, addition);
      held.add(addition.id);
    }
    validateStash(stash);
    const expected = stashRevision ?? current?.revision ?? 0;
    const next = { ...stash, revision: expected + 1, updatedAt: Date.now() };
    const op = { op: "put", store: "stash", value: { key: "stash", ...next } };
    if (expected === 0) op.expectAbsent = true; else op.expectRevision = expected;
    ops.push(op);
  }
  ops.push({ op: "put", store: "meta", value: { key: "active", id: record.id, revision: record.revision } });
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
    // A racing duplicate may have landed first: a build or receipt that
    // already exists, or a stash revision moved by the winner, means the
    // operation already committed. Report it instead of failing.
    if (e?.name === "AlreadyExists" || e?.name === "RevisionConflict") {
      const landed = await library.backend.get("meta", receiptKey(plan.operationId));
      if (landed) return { status: "duplicate", recordId: landed.recordId };
    }
    throw e;
  }
  return { status: "created", record };
}
