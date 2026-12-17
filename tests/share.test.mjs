// Checks how today's candle follows the live price.  Run:  node --test tests/share.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

// The page expects a browser, so give it the few parts it touches.
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { querySelectorAll: () => [] };
const { moveCandle } = await import("../static/js/pages/share.js");

const at = (context, time) => context.mock.timers.enable({ apis: ["Date"], now: new Date(`${time}+05:30`) });
const yesterday = () => ({ dates: ["2026-12-16"], open: [100], high: [110], low: [90], close: [105], volume: [5000] });

test("before the first update of the day, only the price is known, not the open, high or low", context => {
  at(context, "2026-12-17T10:30");
  const file = yesterday();
  moveCandle(file, 107);
  moveCandle(file, 103);
  assert.equal(file.onlyPrice, true);
  assert.deepEqual([file.dates, file.open, file.high, file.low, file.close], [["2026-12-16", "2026-12-17"], [100, 103], [110, 103], [90, 103], [105, 103]]);
});
test("after an update, the real open stays and the live price moves the rest", context => {
  at(context, "2026-12-16T10:30");
  const file = yesterday();
  moveCandle(file, 112);
  moveCandle(file, 88);
  assert.deepEqual([file.onlyPrice, file.open, file.high, file.low, file.close], [undefined, [100], [112], [88], [88]]);
});
test("no candle is started while the market is closed", context => {
  at(context, "2026-12-17T08:00");
  const file = yesterday();
  moveCandle(file, 107);
  assert.deepEqual(file, yesterday());
});
