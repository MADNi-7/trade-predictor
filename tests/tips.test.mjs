// Checks that tips are read correctly, and that their chances are looked up correctly.  Run:  node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findCompanies, isOption, judge, outcome, prepare, promises, readTip } from "../static/js/tips.js";

const shares = prepare([["RELIANCE.NS", "Reliance Industries Limited"], ["SBIN.NS", "State Bank of India"], ["TATASTEEL.NS", "Tata Steel Limited"], ["TATAPOWER.NS", "The Tata Power Company Limited"], ["M&M.NS", "Mahindra & Mahindra Limited"],
  ["ETERNAL.NS", "Eternal Limited"], ["IDEA.NS", "Vodafone Idea Limited"], ["PAKKA.NS", "Pakka Limited"], ["RPOWER.NS", "Reliance Power Limited"], ["AAPL", "Apple Inc.", "us"]].map(([symbol, name, country = "in"]) => ({ symbol, name, country })));
const first = text => findCompanies(text, shares)[0]?.symbol;
const read = (text, price) => { const { way, entry, targets, stop, days } = readTip(text, price); return [way, entry, targets.map(one => Math.round(one * 100) / 100), stop && Math.round(stop * 100) / 100, days]; };

test("the share is found by symbol, name, nickname and Hindi name", () => {
  assert.deepEqual(["BUY SBIN NOW", "tata steel le lo", "रिलायंस खरीदें", "zomato buy", "M&M buy 3600", "RPOWER tgt 60", "एसबीआई में खरीदारी"].map(first),
    ["SBIN.NS", "TATASTEEL.NS", "RELIANCE.NS", "ETERNAL.NS", "M&M.NS", "RPOWER.NS", "SBIN.NS"]);
});
test("ordinary words are not taken for shares", () => {
  assert.deepEqual(["good idea, buy now", "pakka profit", "hello how are you", "buy apple"].map(first), [undefined, undefined, undefined, undefined]);
  assert.equal(first("IDEA buy 11"), "IDEA.NS");
});
test("prices are read from English, Hindi and mixed messages", () => {
  assert.deepEqual(read("BUY SBIN @ 1090 TGT 1150/1180 SL 1060", 1088), [1, 1090, [1150, 1180], 1060, null]);
  assert.deepEqual(read("Reliance le lo bhai 1230 pe, target 1300, SL 1200, 5 din me", 1230), [1, 1230, [1300], 1200, 5]);
  assert.deepEqual(read("अडानी पावर खरीदें लक्ष्य १६० स्टॉप लॉस १४० 2 हफ्ते", 150), [1, null, [160], 140, 10]);
  assert.deepEqual(read("swiggy 209 ka 240 jayega", 210), [1, 209, [240], null, null]);
  assert.deepEqual(read("target price 1,000 stop loss at 380", 412), [1, null, [1000], 380, null]);
});
test("a comma can stand inside a price or between two", () => {
  assert.deepEqual(read("tgt 2,700, 2,800 sl 2,480", 2540)[2], [2700, 2800]);
  assert.deepEqual(read("tgt 500,520 sl 440", 450)[2], [500, 520]);
});
test("percentages and doubling become prices", () => {
  assert.deepEqual(read("10% upside in 2 weeks, stop loss 3%", 200), [1, null, [220], 194, 10]);
  assert.deepEqual(read("paisa double in 3 months", 50), [1, null, [100], null, 63]);
});
test("the prices decide between buying and selling, not the word sell", () => {
  assert.equal(read("sell INFY target 1450 stoploss 1520", 1500)[0], -1);
  assert.equal(read("buy at 450, sell at target 500, sl 430", 450)[0], 1);
});
test("phone numbers, fees and accuracy are not prices", () => {
  const tip = readTip("SBIN target 1150 sl 1060, 95% accuracy, call 98765 43210, fees 5000", 1088);
  assert.deepEqual([tip.targets, tip.stop, tip.sureness], [[1150], 1060, 95]);
});
test("options are recognised, but the Hindi word pe is not an option", () => {
  assert.deepEqual(["BANKNIFTY 63500 CE buy", "RELIANCE 1300 PE", "nifty 25600 pe kharido", "SBIN 1090 pe lelo", "tata steel target 170"].map(isOption), [true, true, true, false, false]);
});
test("warning signs are named with the words that gave them away", () => {
  assert.deepEqual(promises("100% sure, jaldi join t.me/vip, paisa double").map(one => one.name), ["sure", "hurry", "join", "huge"]);
  assert.deepEqual(promises("Tata Steel target 170 stop loss 158"), []);
});

const history = JSON.parse(readFileSync(new URL("../models/tips.json", import.meta.url), "utf8"));
const tip = { way: 1, price: 100, target: 110, stop: 95, days: 20, move: 0.02 };
test("chances make sense: parts of one, and falling with distance", () => {
  const real = outcome(history, tip), far = outcome(history, { ...tip, target: 120 }), tight = outcome(history, { ...tip, stop: 98 }), soon = outcome(history, { ...tip, days: 3 });
  assert.ok(Math.abs(real.hit + real.stopped + real.open - 1) < 0.001);
  assert.ok(far.hit < real.hit && tight.hit < real.hit && soon.hit < real.hit);
  assert.ok(outcome(history, { ...tip, stop: null }).hit > real.hit && outcome(history, { ...tip, stop: null }).stopped < 0.01);
});
test("a tip exactly on the counted steps gives the counted number", () => {
  const real = outcome(history, { ...tip, target: 106, stop: 96 }), at = (list, value) => list.indexOf(value);                  // 3 and 2 usual moves
  assert.ok(Math.abs(real.hit - history.buy[at(history.days, 20)][at(history.targets, 3)][at(history.stops, 2)][0]) < 1e-6);
});
test("the count really held in the years after it", () => {
  for (const { said, happened } of history.test.groups) assert.ok(Math.abs(said - happened) < 0.05);
});

const chart = { dates: ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"], high: [130, 104, 111, 112], low: [80, 99, 101, 94], close: [100, 103, 109, 95] };
const kept = { way: 1, price: 100, target: 110, stop: 95, day: "2026-12-17", days: 5 };
test("a saved tip is judged only by later days", () => {
  assert.deepEqual([judge(kept, chart).state, judge(kept, chart).day], ["target", "2026-12-21"]);
  assert.equal(judge({ ...kept, target: 115 }, chart).state, "stop");
  assert.deepEqual([judge({ ...kept, target: 150, stop: 50 }, chart, "2026-12-22").state, judge({ ...kept, target: 150, stop: 50 }, chart).left], ["running", 2]);
  assert.equal(judge({ ...kept, target: 150, stop: 50, days: 2 }, chart).state, "over");
  assert.equal(judge({ ...kept, way: -1, target: 95, stop: 110 }, chart).state, "stop");
  assert.equal(judge(kept, null, "2026-12-18").state, "running");
});
