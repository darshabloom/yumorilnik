import { test } from "node:test";
import assert from "node:assert/strict";
import { aucklandEventDate, formatNzEventDate } from "../lib/aucklandEventDate.ts";

test("Auckland event date changes at local midnight in summer", () => {
  assert.equal(aucklandEventDate(new Date("2026-12-13T10:59:59Z")), "2026-12-13");
  assert.equal(aucklandEventDate(new Date("2026-12-13T11:00:00Z")), "2026-12-14");
});
test("Auckland event date changes at local midnight in winter", () => {
  assert.equal(aucklandEventDate(new Date("2026-06-13T11:59:59Z")), "2026-06-13");
  assert.equal(aucklandEventDate(new Date("2026-06-13T12:00:00Z")), "2026-06-14");
});

test("public event dates use NZ day/month/year without timezone shifts", () => {
  assert.equal(formatNzEventDate("2026-12-31"), "31/12/2026");
  assert.equal(formatNzEventDate("2027-01-02"), "02/01/2027");
  assert.equal(formatNzEventDate("2028-02-29"), "29/02/2028");
  assert.equal(formatNzEventDate(""), "");
});
