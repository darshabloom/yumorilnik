import { test } from "node:test";
import assert from "node:assert/strict";
import { aucklandEventDate } from "../lib/aucklandEventDate.ts";

test("Auckland event date changes at local midnight in summer", () => {
  assert.equal(aucklandEventDate(new Date("2026-12-13T10:59:59Z")), "2026-12-13");
  assert.equal(aucklandEventDate(new Date("2026-12-13T11:00:00Z")), "2026-12-14");
});
test("Auckland event date changes at local midnight in winter", () => {
  assert.equal(aucklandEventDate(new Date("2026-06-13T11:59:59Z")), "2026-06-13");
  assert.equal(aucklandEventDate(new Date("2026-06-13T12:00:00Z")), "2026-06-14");
});
