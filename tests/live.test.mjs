// Checks what the page does with each live price.  Run:  node --test tests/live.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

// live.js expects a browser, so give it the few parts it touches.
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { querySelectorAll: () => [] };
globalThis.CSS = { escape: text => text };
const { receive, unpack } = await import("../static/js/live.js");
const { store } = await import("../static/js/store.js");

const fresh = () => {
  store.market = { indexes: [{ symbol: "^BSESN", value: 83_500, day: 0 }], shares: [{ symbol: "TCS", price: 2500, day: 0 }],
    gold: { price: 125_000, change: -1000, day: -0.008, settled: 125_000, token: 3600 } };
  return store.market;
};

test("a real message from the stream is unpacked correctly", () => {
  const message = "CgdCVEMtVVNEFQ95K0cYoN/q6M9oIgNVU0QqA0NDQzApOAFFpx5HwEiAwL/14AFVWSUwR12XMCpHZUAzsMR9484sR7ABgMC/9eAB2AEE4AGAwL/14AHoAYDAv/XgAfIBA0JUQ4ECAAAAQBcwc0GJAgAA9CGAr2lC9QJAM7DE/QKnHkfA";
  const tick = unpack(message);
  assert.equal(tick.symbol, "BTC-USD");
  assert.ok(tick.price > 40_000 && tick.price < 50_000);
  assert.equal(new Date(tick.time).getUTCFullYear(), 2026);
});
test("a new share price is used", () => {
  const market = fresh();
  assert.equal(receive({ symbol: "TCS.NS", price: 2550, day: 2, time: 1000 }), "TCS");
  assert.deepEqual([market.shares[0].price, market.shares[0].day], [2550, 0.02]);
});
test("old and repeated prices are ignored", () => {
  const market = fresh();
  receive({ symbol: "^BSESN", price: 83_528, day: -1, time: 5000 });
  assert.equal(receive({ symbol: "^BSESN", price: 83_537, day: -1, time: 5000 }), null);
  assert.equal(receive({ symbol: "^BSESN", price: 80_000, day: -1, time: 4000 }), null);
  assert.equal(market.indexes[0].value, 83_528);
});
test("impossible and unknown prices are ignored", () => {
  const market = fresh();
  for (const [symbol, price, day] of [["TCS.NS", 25_000, 900], ["TCS.NS", -5, 1], ["TCS.NS", NaN, 1], ["TCS.NS", 2510, NaN], ["NOPE.NS", 10, 1], ["PAXG-USD", 9000, 1]]) {
    assert.equal(receive({ symbol, price, day, time: Date.now() + Math.random() * 1e6 }), null);
  }
  assert.equal(market.shares[0].price, 2500);
});
test("gold follows the gold token, and its change grows by the same amount", () => {
  const { gold } = fresh();
  assert.equal(receive({ symbol: "PAXG-USD", price: 3636, day: 1, time: 1 }), "gold");
  assert.equal(Math.round(gold.price), 126_250);
  assert.equal(Math.round(gold.change), 250);
});
