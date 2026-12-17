// One share: its chart, and what may happen if you buy it.
import { candles, chanceBar, reachBar } from "../charts.js";
import { change, count, day, direction, longDay, marketHours, ofHundred, percent, price, rupees, shortName, signedRupees, time, todayInIndia } from "../format.js";
import { choice, live, make, section, table } from "../dom.js";
import { calmly, isLive } from "../live.js";
import { quote, readShare, save, saved, store } from "../store.js";
import { howSure, sureChoice } from "../sure.js";
import { addPractice } from "./practice.js";
import { scoreFact } from "./quant.js";
import { star } from "./shares.js";

const SPANS = { 22: "1 month", 66: "3 months", 125: "6 months", 250: "1 year" };
const ENOUGH_TRADES = 500;              // fewer past trades than this is too few to judge
const MUCH_LESS = 4;                    // a share whose range held this many times less than promised gets a warning

function yearRange(line) {
  const dot = make("i");
  dot.style.left = `${(line.price - line.low) / (line.high - line.low) * 100}%`;
  return make("div.year-range", { role: "img", "aria-label": `Between ${price(line.low)} and ${price(line.high)} in the last year` },
    make("span", price(line.low)), make("div", dot), make("span", price(line.high)));
}

function facts(line, file, score) {
  const traded = file.volume.at(file.onlyPrice ? -2 : -1), busy = traded / file.usual_volume;
  const rows = [
    ["Lowest and highest in a year", yearRange(line)],
    ["Change in a week, month, year", make("span", [line.week, line.month, line.year].map(value => make(`b.${direction(value)}`, change(value))))],
    ["Usual move in a day", percent(line.swing, 1)],
    [file.unfinished ? "Shares traded so far today" : "Shares traded", `${count(traded)}, ${busy.toFixed(1)} times the usual day`],
    ["Sector", line.sector],
    ...(score ? [score] : []),
  ];
  return make("dl.facts", rows.map(([name, value]) => make("div", make("dt", name), make("dd", value))));
}

function verdict(chance) {
  if (chance < 0.45) return "A loss is a little more likely than a profit.";
  if (chance > 0.55) return "A profit is a little more likely than a loss.";
  return "That is like tossing a coin.";
}

/**
 * Moves today's candle to the newest price, or starts a new one if the last update was before the market opened.
 * Live prices come without the day's open, high and low, so a new candle is only a dash at the price until the next update.
 */
export function moveCandle(file, now) {
  if (file.dates.at(-1) !== todayInIndia()) {
    if (!marketHours().open) return;
    file.dates.push(todayInIndia());
    file.volume.push(0);
    file.onlyPrice = true;
  }
  const last = file.dates.length - 1;
  if (file.onlyPrice) {
    for (const column of ["open", "high", "low", "close"]) file[column][last] = now;
    return;
  }
  file.close[last] = now;
  file.high[last] = Math.max(file.high[last], now);
  file.low[last] = Math.min(file.low[last], now);
}

/** The answer to "what if I buy it?", first in one look and then in numbers. */
function answer(file, line, { amount, hold }) {
  const { cost, holds, report } = store.setup, { chance, ranges, targets, nearly_sure: nearly } = file.holds[hold], test = report.holds[hold];
  const sure = howSure(), [bad, good] = ranges[sure], tested = test.ranges[sure], alone = tested.by_share[line.symbol], started = file.unfinished || marketHours().open, harder = alone * 100 < sure - MUCH_LESS;
  const past = test.by_chance.find(group => group.low <= chance && chance < group.high), profits = Math.round(chance * 100);
  const split = make("div.split", { "aria-hidden": "true" }, make("i", `${profits} profit`), make("i", `${100 - profits} loss`));
  split.firstChild.style.width = `${profits}%`;
  const done = make("p.note", { role: "status" });
  const practise = make("button.solid", { type: "button", onclick: () => {
    addPractice({ symbol: line.symbol, amount, hold, price: line.price, when: store.market.updated, chance });
    done.replaceChildren(`Added at ${price(line.price)}. `, make("a", { href: "#/practice" }, "See your practice trades"));
  } }, "Try it with pretend money");
  const average = ({ target, chance: reach, missed }) => reach * target + (1 - reach) * missed;
  const nearlyAverage = 0.95 * nearly.target + 0.05 * nearly.missed;

  return [
    make("div.slip",
      make("div",
        make("p", `If you put ${rupees(amount)} in ${shortName(line.name)} for ${holds[hold]}, you should get back between`),
        make("p.answer", `${rupees(amount * (1 + bad))} and ${rupees(amount * (1 + good))}`),
        reachBar(bad, good, { now: `you put in ${rupees(amount)}`, bad: `${rupees(-amount * bad)} less`, good: `${rupees(amount * good)} more` }),
        make("p", make("b", harder ? `We aim for ${sure} times out of 100, but this share is harder to judge. ` : `This should be right ${sure} times out of 100. `), `In our test on 2021 to 2026 it was right ${ofHundred(tested.inside)} times for all shares${alone ? `, ${harder ? "but only" : "and"} ${ofHundred(alone)} for this one` : ""}.`),
        make("p.note", `The other times it ends outside, sometimes far outside. Being more sure means a wider range. Counted from ${started ? "today’s" : "the next"} opening price, with about ${rupees(amount * cost)} of costs taken off.`)),
      make("div",
        make("p", "Will it be a profit?"),
        make("p.answer", ofHundred(chance)), split,
        make("p", `${verdict(chance)} Nobody can know this for one share.`),
        make("p.note", past && past.trades >= ENOUGH_TRADES ? `In the test, ${ofHundred(past.happened)} such trades made a profit.` : "Too few trades in the test were like this one to judge it."),
        practise, done)),
    make("p.after-slip", "Want a profit 95 times out of 100? No forecast can give you that. Waiting for years has. ", make("a", { href: "#/record" }, "See what history says")),
    section("What if you sell as soon as you are up?",
      table(["Sell when you are up", "How many of 100 get there", "The others end at", "Average of all"], targets.map(row => [
        `${rupees(amount * row.target)} (${percent(row.target)})`, chanceBar(row.chance),
        signedRupees(amount * row.missed), make(`b.${direction(average(row))}`, signedRupees(amount * average(row)))]), "targets"),
      make("p", "Small gains are reached often, but the trades that miss lose more than that. Winning often is not the same as making money."),
      make("p.note", nearly.target > 0
        ? `To get there 95 times out of 100, you could ask for a gain of only ${rupees(amount * nearly.target)}. The other 5 lose about ${rupees(-amount * nearly.missed)} each, so the average trade still ${nearlyAverage < 0 ? "loses" : "makes"} ${rupees(Math.abs(amount * nearlyAverage))}.`
        : `Here not even a tiny gain is reached 95 times out of 100 in ${holds[hold]}, once costs are paid.`)),
  ];
}

export default async function share(symbol, signal) {
  const line = quote(symbol);
  if (!line) return ["Not found", make("h1", "No such share"), make("p", "Pick one from the ", make("a", { href: "#/shares" }, "list of shares"), ".")];
  const [file, score] = await Promise.all([readShare(symbol), scoreFact(`${symbol}.NS`)]), trade = saved("trade", { amount: 10000, hold: 10 });
  let span = saved("span", 125);
  const chart = make("div"), result = make("div", { "aria-live": "polite" });

  const drawChart = () => {
    const { middle, ranges } = file.holds[trade.hold], { cost, holds } = store.setup, sure = howSure(), [bad, good] = ranges[sure];
    chart.replaceChildren(candles(file, span, { hold: Number(trade.hold), bad: bad + cost, middle: middle + cost, good: good + cost, sure }),
      make("p.note", `The grey shape shows where the price should be, up to ${holds[trade.hold]} from now, ${sure} times out of 100.`));
  };
  const drawResult = () => result.replaceChildren(...answer(file, line, trade));
  const amount = make("input", { id: "amount", type: "number", inputMode: "numeric", min: 1000, max: 10000000, step: "any", value: trade.amount,
    oninput: () => {
      warning.hidden = amount.checkValidity();
      if (amount.checkValidity()) { trade.amount = Number(amount.value); save("trade", trade); drawResult(); }
    } });
  const warning = make("p.note.down", { hidden: true }, "Please enter an amount from ₹1,000 to ₹1,00,00,000.");
  const moved = make("b"), moment = make("span");
  const drawPrice = () => {
    moved.textContent = `${signedRupees(line.price - line.price / (1 + line.day))} (${change(line.day, 2)})`;
    moved.className = direction(line.day);
    moment.textContent = isLive() ? "Live price. " : file.unfinished ? `Price at ${time(store.market.updated)}. ` : `Close on ${day(file.dates.at(-1))}. `;
  };
  const drawAll = calmly(() => { moveCandle(file, line.price); drawPrice(); drawChart(); }, 2000);
  addEventListener("price", event => { if (event.detail === symbol) drawAll(); }, { signal });
  drawPrice();
  drawChart();
  drawResult();

  return [shortName(line.name),
    make("div.quote", make("div", make("h1", shortName(line.name)), make("p.dateline", `${line.symbol} on NSE. `, moment,
      make("a", { href: `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(symbol)}`, rel: "noopener" }, "Open on NSE"))),
      make("div", make("p.big", live(symbol, "price", price(line.price))), make("p", moved)), star(symbol)),
    choice("Show", SPANS, span, value => { span = Number(value); save("span", span); drawChart(); }),
    chart, facts(line, file, score),
    section("What if you buy?",
      make("div.filters", make("label.pick", make("span", "Amount in rupees"), amount),
        choice("Keep it for", store.setup.holds, trade.hold, value => { trade.hold = Number(value); save("trade", trade); drawChart(); drawResult(); }),
        sureChoice(() => { drawChart(); drawResult(); })),
      warning, result),
    make("p.note", `Chances use prices up to the close on ${longDay(file.unfinished || file.onlyPrice ? file.dates.at(-2) : file.dates.at(-1))}. They change once a day.`)];
}
