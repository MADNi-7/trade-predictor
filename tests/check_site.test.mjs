// Makes sure the website check really notices problems.  Run:  node --test tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { dutyShift, findProblems, read } from "../check_site.mjs";

const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
const healthy = () => ({
  missing: [], open: true, now: new Date("2026-12-17T11:45:00+05:30"), setup: {},
  market: {
    updated: "2026-12-17T11:41+05:30", list: { shares: Array(5).fill({}) },
    shares: Array.from({ length: 80 }, (_, i) => ({ symbol: `S${i}`, price: 100 + i, day: 0.01, chance: { 5: 0.48, 10: 0.5, 20: 0.52 } })),
  },
  world: { updated: "2026-12-17T07:47+05:30", companies: Array(44_000).fill([]) },
  quant: { newest: { saved: "2026-12-16T18:10+05:30", shares: Array(1000).fill([]) }, portfolio: { history: [["2026-12-15", 1_000_000], ["2026-12-16", 1_012_000]] } },
  gold: { price: 125_000, holds: { 5: { ranges: { 80: [-0.03, 0.04], 95: [-0.06, 0.07] } } }, history: days.map((day, i) => [day, 125_000 + i * 100]) },
  fund: days.map((day, i) => [day, (125_000 + i * 100) / 1200]),
  ticks: { all: 500, shares: new Set(Array.from({ length: 60 }, (_, i) => `S${i}.NS`)), others: new Set() },
});
const problemsWhen = change => { const seen = healthy(); change(seen); return findProblems(seen).join(" "); };

test("a healthy website has no problems", () => assert.deepEqual(findProblems(healthy()), []));
test("missing files are noticed", () => assert.match(problemsWhen(seen => seen.missing.push("style.css")), /style\.css/));
test("a website without price files is noticed", () => assert.match(problemsWhen(seen => { seen.market = null; }), /could not be read/));
test("old prices are noticed", () => {
  assert.match(problemsWhen(seen => { seen.market.updated = "2026-12-17T07:47+05:30"; }), /4\.0 hours old/);
  assert.equal(problemsWhen(seen => { seen.open = false; seen.market.updated = "2026-12-17T07:47+05:30"; }), "");   // fine when the market is closed
});
test("impossible share prices are noticed", () => {
  assert.match(problemsWhen(seen => { seen.market.shares[3].price = 0; }), /S3/);
  assert.match(problemsWhen(seen => { seen.market.shares[7].chance[10] = 1.4; }), /S7/);
  assert.match(problemsWhen(seen => { seen.market.shares.length = 50; }), /Only 50/);
});
test("an impossible price range is noticed", () => {
  assert.match(problemsWhen(seen => { seen.gold.holds[5].ranges[95] = [0.07, -0.06]; }), /upside down/);
  assert.match(problemsWhen(seen => { seen.gold.holds[5].ranges[95] = [null, undefined]; }), /upside down/);
});
test("a missing, old or short worldwide list is noticed", () => {
  assert.match(problemsWhen(seen => { seen.world = null; }), /not online/);
  assert.match(problemsWhen(seen => { seen.world.updated = "2026-12-15T19:47+05:30"; }), /40 hours old/);
  assert.match(problemsWhen(seen => { seen.world.companies.length = 900; }), /Only 900 companies/);
});
test("old or missing quant scores and impossible portfolio jumps are noticed", () => {
  assert.match(problemsWhen(seen => { seen.quant = null; }), /not online/);
  assert.match(problemsWhen(seen => { seen.quant.newest.saved = "2026-12-09T18:10+05:30"; }), /7 days old/);
  assert.match(problemsWhen(seen => { seen.quant.newest.shares.length = 300; }), /Only 300 shares/);
  assert.match(problemsWhen(seen => { seen.quant.portfolio.history.push(["2026-12-17", 700_000]); }), /split was probably missed/);
});
test("silent live prices are noticed, but only while the market is open", () => {
  assert.match(problemsWhen(seen => seen.ticks.shares.clear()), /only 0 shares/);
  assert.equal(problemsWhen(seen => { seen.ticks.shares.clear(); seen.open = false; }), "");
});
test("a change in import duty is noticed", () => {
  const seen = healthy();
  seen.fund = seen.fund.map(([day, price], i) => [day, i >= 37 ? price * 1.06 / 1.15 : price]);     // duty cut from 15% to 6%
  assert.ok(dutyShift(seen.gold.history, seen.fund) < -0.07);
  assert.match(findProblems(seen).join(" "), /Import duty has probably changed/);
});
test("one failed answer is not an alarm, but three are", async () => {
  const real = globalThis.fetch;
  let asked = 0;
  try {
    globalThis.fetch = async () => { asked += 1; if (asked === 1) throw new Error("no connection"); return { ok: asked >= 3 }; };
    assert.ok((await read("style.css", [0, 0, 0])).ok);
    globalThis.fetch = async () => ({ ok: false });
    assert.equal(await read("style.css", [0, 0, 0]), null);
  } finally { globalThis.fetch = real; }
});
