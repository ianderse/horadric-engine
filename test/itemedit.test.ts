import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEdits } from "../web/itemedit.js";

const detail = {
  sockets: 2,
  props: [
    { key: "2:hp", label: "+10-20 to Life", min: 10, max: 20, editable: true },
    { key: "3:fireresist", label: "+30% Fire Resist", min: 30, max: 30, editable: false },
  ],
};

test("valid rolls and fillers pass", () => {
  assert.deepEqual(validateEdits(detail, { rolls: { "2:hp": 15 }, fillers: ["r01", null] }), []);
});

test("out-of-range roll is rejected", () => {
  assert.match(validateEdits(detail, { rolls: { "2:hp": 999 }, fillers: ["r01", null] })[0], /outside 10–20/);
});

test("non-integer roll is rejected", () => {
  assert.match(validateEdits(detail, { rolls: { "2:hp": 15.5 }, fillers: [] })[0], /whole number/);
});

test("wrong socket count is rejected", () => {
  assert.match(validateEdits(detail, { rolls: {}, fillers: ["r01"] })[0], /Expected 2 socket fillers/);
});

test("fixed properties are not validated against edits", () => {
  assert.deepEqual(validateEdits(detail, { rolls: { "3:fireresist": 99 }, fillers: [null, null] }), []);
});
