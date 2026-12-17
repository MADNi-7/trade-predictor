// Gold in India: the price, why it moved, and where it may go.
import { lines, reachBar } from "../charts.js";
import { change, day, direction, level, longDay, ofHundred, percent, rupees, shortRupees, signedRupees, time } from "../format.js";
import { choice, make, section, table } from "../dom.js";
import { calmly } from "../live.js";
import { read, save, saved, store } from "../store.js";
import { howSure, sureChoice } from "../sure.js";

const PURITY = { "24 carat": 1, "22 carat": 0.916, "18 carat": 0.75 };
const WEIGHTS = { "1 gram": 0.1, "10 grams": 1, "1 tola": 1.16638 };                   // compared with 10 grams
const SPANS = { 66: "3 months", 250: "1 year", 1300: "5 years" };
const DUTY_CHANGES = [{ date: "2022-07-01", text: "Import duty up to 15%" }, { date: "2024-07-24", text: "Duty cut to 6%", row: 1 }, { date: "2026-05-13", text: "Duty back up to 15%" }];

const PHRASES = {
  world: [amount => `the world price rose, adding ${amount}`, amount => `the world price fell, taking off ${amount}`],
  rupee: [amount => `a weaker rupee added ${amount}`, amount => `a stronger rupee took off ${amount}`],
  duty: [amount => `higher import duty added ${amount}`, amount => `lower import duty took off ${amount}`],
};

/** One sentence on why the price changed, biggest reason first. Reasons worth less than ₹50 are left out. */
export function whyGoldMoved(causes) {
  const parts = Object.keys(PHRASES).filter(cause => Math.abs(causes[cause]) >= 50).sort((a, b) => Math.abs(causes[b]) - Math.abs(causes[a]))
    .map(cause => PHRASES[cause][causes[cause] > 0 ? 0 : 1](rupees(Math.abs(causes[cause]))));
  if (!parts.length) return "Hardly anything changed.";
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

/** The causes as bars to the left (cheaper) or right (dearer), adding up to the whole change like a bill. */
function causeBars(move) {
  const rows = [["World price", move.world, "Gold in dollars, set in New York and London"], ["Rupee", move.rupee, "A weaker rupee makes imported gold cost more"], ["Import duty", move.duty, "Tax the Indian government adds"]];
  const widest = Math.max(...rows.map(row => Math.abs(row[1])), 1);
  return make("div.causes", rows.map(([name, amount, note]) => {
    const bar = make(`i.${amount < 0 ? "loss" : "gain"}`);
    bar.style.width = `${Math.abs(amount) / widest * 50}%`;
    return make("div", make("span", make("b", name), make("small", note)), make("div.cause-bar", bar), make(`b.${direction(Math.round(amount))}`, signedRupees(amount)));
  }), make("p.total", make("span", `Change since ${day(move.from)}`), make("b", { className: direction(move.change) }, `${signedRupees(move.change)} (${change(move.change / move.price)})`)));
}

function forecast(file) {
  const { holds, gold_report: test } = store.setup, cards = make("div.forecast"), promise = make("p");
  const draw = () => {
    const sure = howSure(), tested = Object.keys(holds).map(hold => Math.round(test[hold].ranges[sure].inside * 100)), least = Math.min(...tested), most = Math.max(...tested);
    cards.replaceChildren(...Object.entries(holds).map(([hold, label]) => {
      const { chance, ranges } = file.holds[hold], [bad, good] = ranges[sure];
      return make("div", make("h3", `In ${label}, between`), make("p.answer", `${rupees(file.price * (1 + bad))} and ${rupees(file.price * (1 + good))}`),
        reachBar(bad, good, { now: "today", bad: `${rupees(-file.price * bad)} less`, good: `${rupees(file.price * good)} more` }),
        make("p", "Higher than today: ", make("b", ofHundred(chance))));
    }));
    promise.replaceChildren(make("b", `The prices should be right ${sure} times out of 100. `),
      `In our test on 2021 to 2026 they were right ${least === most ? least : `${least} to ${most}`} times. They are for 10 grams of 24 carat.`);
  };
  draw();
  return section("Where may it go?", sureChoice(draw), cards, promise,
    make("p.note", `Will it go up or down? That is much harder. In the test gold was higher a month later ${ofHundred(test[20].went_up)} times anyway, and the forecast did no better than always saying “up”. No one can tell you the day gold will turn.`));
}

function worth(file) {
  const answer = make("p.big", { role: "status" });
  const grams = make("input", { type: "number", inputMode: "decimal", min: 0, step: "any", value: saved("grams", 10), oninput: () => draw() });
  const carat = make("select", { onchange: () => draw() }, Object.keys(PURITY).map(name => make("option", { value: name, selected: name === saved("carat", "22 carat") }, name)));
  const draw = () => {
    const value = Math.max(0, Number(grams.value)) / 10 * PURITY[carat.value] * file.price;
    save("grams", Number(grams.value)); save("carat", carat.value);
    answer.replaceChildren(rupees(value), make("small", ` for the gold alone, or ${rupees(value * 1.03)} with 3% GST`));
  };
  draw();
  return section("What is your gold worth?", make("div.filters", make("label.pick", make("span", "Weight in grams"), grams), make("label.pick", make("span", "Purity"), carat)), answer,
    make("p.note", "Jewellers add making charges when you buy, and may pay less than this when you sell."));
}

/** Between updates only the world price moves, so a live change is added to that cause. */
function catchUp(file) {
  const later = store.market.gold.price - file.price;
  file.price += later;
  for (const move of Object.values(file.moves)) { move.world += later; move.change += later; }
}

export default async function gold(_, signal) {
  const file = await read("gold"), move = file.moves.Today;
  const why = make("div"), chart = make("div"), title = make("h1"), summary = make("p"), prices = make("div");
  let span = saved("goldSpan", 250), period = "Today";
  const drawWhy = () => why.replaceChildren(causeBars(file.moves[period]), make("p", whyGoldMoved(file.moves[period])));
  const drawPrice = () => {
    catchUp(file);
    title.textContent = `Gold is ${move.change < 0 ? "down" : "up"} ${rupees(Math.abs(move.change))} at ${rupees(file.price)}`;
    summary.textContent = `The all-India price of 10 grams of 24 carat, without GST or making charges. ${whyGoldMoved(move)}`;
    prices.replaceChildren(table(["", ...Object.keys(WEIGHTS)], Object.entries(PURITY).map(([name, pure]) => [name, ...Object.values(WEIGHTS).map(weight => rupees(file.price * pure * weight))])));
    drawWhy();
  };
  addEventListener("price", event => { if (event.detail === "gold") drawLater(); }, { signal });
  const drawLater = calmly(drawPrice, 2000);
  const drawChart = () => {
    const shown = file.history.slice(-span);
    chart.replaceChildren(lines({ dates: shown.map(row => row[0]), series: [{ color: "var(--ink)", values: shown.map(row => row[1]) }], axis: shortRupees, marks: DUTY_CHANGES, label: "Gold price for 10 grams of 24 carat" }));
  };
  drawPrice();
  drawChart();
  const days = file.days.map(([date, value], i) => ({ date, value, before: file.days[i - 1]?.[1] })).slice(1).reverse();

  return ["Gold",
    make("div.lead", make("p.dateline", `${longDay(store.market.updated.slice(0, 10))}. Checked at ${time(store.market.updated)}, moving with the world price since.`), title, summary),
    make("div.columns.two",
      section("Price today", prices,
        make("p.note", `Worked out from the world price ($${level(file.world)} an ounce), the rupee (₹${level(file.rupee)} a dollar) and ${percent(file.duty)} import duty. Over 28 days it was within 0.65% of the official IBJA rate on average.`),
        make("p.note", make("b", "Which city is this? "), "None. It is one price for all of India, because the world price, the rupee and import duty are the same everywhere. Rates in your city can differ a little, and shops add 3% GST and making charges.")),
      section("Why did it move?", choice("Over", Object.fromEntries(Object.keys(file.moves).map(label => [label, label])), period, label => { period = label; drawWhy(); }), why)),
    section("The price over time", choice("Show", SPANS, span, value => { span = Number(value); save("goldSpan", span); drawChart(); }), chart),
    forecast(file),
    make("div.columns.two",
      section("Day by day", table(["5 pm price", "10 grams", "Change", ""], days.map(({ date, value, before }) => [longDay(date), rupees(value), make(`b.${direction(value - before)}`, signedRupees(value - before)), make(`span.${direction(value - before)}`, change(value / before - 1))]))),
      worth(file))];
}
