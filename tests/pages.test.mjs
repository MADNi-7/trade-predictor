// Draws the forecast pages with made-up numbers, and checks that the words and the numbers agree.  Run:  node --test tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

// The pages expect a browser. This is the little of it that they touch.
class Node {
  constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, style: {}, className: "", hidden: false }); }
  append(...more) { this.children.push(...more.map(one => (one instanceof Node ? one : String(one)))); }
  replaceChildren(...more) { this.children = []; this.append(...more); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener() {}
  checkValidity() { return true; }
  get firstChild() { return this.children[0]; }
  get nodeType() { return 1; }
  get textContent() { return this.children.map(one => (one instanceof Node ? one.textContent : one)).join(""); }
  set textContent(text) { this.children = [String(text)]; }
  all(name) { return this.children.flatMap(one => (one instanceof Node ? [...(one.className.split(" ").includes(name) || one.tag === name ? [one] : []), ...one.all(name)] : [])); }
}
for (const name of ["value", "type", "checked", "onchange", "onclick", "href", "rel"]) Node.prototype[name] = undefined;
const saved = new Map();
Object.assign(globalThis, {
  matchMedia: () => ({ matches: true }), addEventListener() {}, ResizeObserver: class { observe() {} },
  localStorage: { getItem: name => saved.get(name) ?? null, setItem: (name, value) => saved.set(name, value) },
  document: { querySelectorAll: () => [], createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag) },
});
const { store } = await import("../static/js/store.js");
const { default: share } = await import("../static/js/pages/share.js");
const { default: record } = await import("../static/js/pages/record.js");

const tested = (calm, inside) => ({ inside, calm, jumpy: 0.96, by_share: { TCS: inside - 0.02 }, usual_bad: -0.11, usual_good: 0.12, worst_month: "2026-10", inside_worst_month: 0.85 });
const hold = right => ({
  right, right_range: [0.48, 0.53], usual_answer_right: 0.503, average_result: 0.003, made_profit: 0.5, trades: 1000, from: "2021-01-01", to: "2026-12-01", picks_vs_all: 0.001, picks_vs_all_range: [-0.003, 0.005],
  by_chance: [{ low: 0.45, high: 0.5, trades: 9000, said: 0.48, happened: 0.5 }], targets: { by_chance: [] }, money: { dates: ["2021-01-01", "2026-12-01"], model: [1e5, 2e5], all: [1e5, 2e5], fund: [1e5, 2e5] },
  ranges: { 80: tested(0.8, 0.812), 90: tested(0.9, 0.909), 95: tested(0.95, 0.958) },
});
const score = { right: 0.51, auc: 0.51, log_loss: 0.69 }, models = { usual: score, simple: score, "simple, free": score, trees: score, deep: score };
const days = { jumped: 0.37, dropped: 0.42, ended_higher: 0.43 }, keep = { "1 month": { profit: 0.572, lost_half: 0 }, "5 years": { profit: 0.952, lost_half: 0.18 } };
store.setup = {
  holds: { 5: "1 week", 10: "2 weeks", 20: "1 month" }, cost: 0.0035, jump: 0.02, sure: [80, 90, 95], trained_up_to: "2026-12-15",
  report: { holds: { 5: hold(0.53), 10: hold(0.51), 20: hold(0.507) }, day: { list: days, all: days } },
  comparison: Object.fromEntries([5, 10, 20].map(days => [`profit_${days}`, models])),
  gold_report: Object.fromEntries([5, 10, 20].map(days => [days, { right: 0.56, went_up: 0.56, ranges: { 80: tested(1, 0.8), 90: tested(1, 0.9), 95: tested(1, 0.94) } }])),
  longer: { market: { from: "1997-07-01", to: "2026-12-16", keep }, single: { from: "2005-06-30", to: "2026-12-16", busiest: 100, keep: { "1 month": { profit: 0.511, lost_half: 0 }, "5 years": { profit: 0.622, lost_half: 0.18 } } } },
};
store.market = { updated: "2026-12-17T18:00+05:30", list: { after: "2026-12-17", record: null, shares: [] }, shares: [{ symbol: "TCS", name: "Tata Consultancy Services Ltd.", sector: "IT", price: 2500, day: -0.02, week: 0, month: 0, year: 0, low: 2000, high: 3000, swing: 0.02 }] };
const trade = { chance: 0.48, middle: 0, ranges: { 80: [-0.07, 0.08], 90: [-0.1, 0.11], 95: [-0.12, 0.14] }, targets: [{ target: 0.01, chance: 0.83, missed: -0.06 }], nearly_sure: { target: -0.001, missed: -0.07 } };
globalThis.fetch = async address => (/share\/TCS/.test(address) ? { ok: true, json: async () => ({ symbol: "TCS", name: "TCS", unfinished: false, last_close: 2500, dates: ["2026-12-16", "2026-12-17"], open: [1, 1], high: [1, 1], low: [1, 1], close: [2500, 2500], volume: [1, 1], usual_volume: 1, holds: { 5: trade, 10: trade, 20: trade } }) } : { ok: false, status: 404 });

const draw = async page => { const holder = new Node("main"); holder.append(...(await page).slice(1).flat()); return holder; };
const text = node => node.textContent.replace(/\s+/g, " ");

test("the share page says in rupees where the money should end, and how sure that is", async () => {
  const page = await draw(share("TCS", new AbortController().signal)), [money, profit] = page.all("answer");
  assert.equal(text(money), "₹8,800 and ₹11,400");
  assert.match(text(page), /₹1,200 less.*₹1,400 more.*This should be right 95 times out of 100\. In our test on 2021 to 2026 it was right 96 of 100 times for all shares, and 94 of 100 for this one/);
  assert.equal(text(profit), "48 of 100");
  assert.match(text(page), /48 profit52 loss.*tossing a coin/);
});
test("choosing less sure gives a narrower range, and the choice is remembered", async () => {
  saved.set("howSure", "80");
  const page = await draw(share("TCS", new AbortController().signal));
  assert.equal(text(page.all("answer")[0]), "₹9,300 and ₹10,800");
  assert.match(text(page), /right 80 times out of 100\. In our test on 2021 to 2026 it was right 81 of 100 times for all shares, and 79 of 100 for this one/);
  saved.set("howSure", "77");                                   // a level that does not exist falls back to the surest
  assert.match(text(await draw(share("TCS", new AbortController().signal))), /right 95 times out of 100/);
  saved.clear();
});
test("a share whose range held much less often than promised gets a warning", async () => {
  const { by_share } = store.setup.report.holds[10].ranges[95], before = by_share.TCS;
  by_share.TCS = 0.86;
  assert.match(text(await draw(share("TCS", new AbortController().signal))), /We aim for 95 times out of 100, but this share is harder to judge\. .* but only 86 of 100 for this one/);
  by_share.TCS = before;
});
test("the record page shows what can be forecast, what cannot, and what waiting did", async () => {
  const page = await draw(record());
  assert.deepEqual(page.all("answer").map(text), ["96 of 100", "52 of 100"]);
  assert.deepEqual(page.all("dots").map(one => [one.children.length, one.all("yes").length]), [[100, 96], [100, 52]]);
  assert.deepEqual(page.all("waiting")[0].all("chance-bar").map(text), ["57", "51", "95", "62"]);
  assert.match(text(page), /18 of 100 had lost half their value.*This is history, not a promise/);
});
test("no page shows a missing number", async () => {
  for (const page of [share("TCS", new AbortController().signal), record()]) assert.doesNotMatch(text(await draw(page)), /NaN|undefined|null/);
});
