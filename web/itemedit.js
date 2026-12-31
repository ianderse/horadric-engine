// Pure validation for item-detail edits, kept DOM-free so it can be tested.
export function validateEdits(detail, edits) {
  const errors = [];
  for (const p of detail.props ?? []) {
    if (!p.editable) continue;
    const v = edits.rolls?.[p.key];
    if (v === undefined) continue;
    if (!Number.isInteger(v)) errors.push(`${p.label}: roll must be a whole number.`);
    else if (v < p.min || v > p.max) errors.push(`${p.label}: roll ${v} is outside ${p.min}–${p.max}.`);
  }
  const fillers = edits.fillers ?? [];
  if ((detail.sockets ?? 0) > 0 && fillers.length !== detail.sockets)
    errors.push(`Expected ${detail.sockets} socket fillers, got ${fillers.length}.`);
  return errors;
}
