// Checks how numbers and names are written.  Run:  node --test tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { bigRupees, change, money, shortName } from "../static/js/format.js";

test("total values are written in crore and lakh crore", () => {
  assert.deepEqual([43_847_626, 1_678_027, 99_999, 5210, 99.4, 1].map(bigRupees), ["₹438 lakh crore", "₹16.8 lakh crore", "₹99,999 crore", "₹5,210 crore", "₹99.4 crore", "₹1 crore"]);
});
test("small prices keep their digits", () => {
  assert.equal(money(0.0123, "USD"), "$0.0123");
  assert.equal(money(327.68, "USD"), "$327.68");
  assert.equal(money(1_354_000, "INR"), "₹13,54,000");
});
test("a change that is not known stays empty", () => assert.deepEqual([change(0.0123), change(-0.0004), change(null)], ["+1.2%", "0.0%", ""]));
test("names lose only their legal ending", () => {
  assert.deepEqual(["Apple Inc.", "Samsung Electronics Co., Ltd.", "Meta Platforms, Inc.", "LTM Ltd. (was LTIMindtree)", "Shell plc", "Limited Brands"].map(shortName),
    ["Apple", "Samsung Electronics", "Meta Platforms", "LTM (was LTIMindtree)", "Shell", "Limited Brands"]);
});
