// One share: its chart, and what may happen if you buy it.
import { candles, reachBar } from "../charts.js";
import { change, count, day, direction, longDay, marketHours, percent, price, rupees, shortName, signedRupees, time, todayInIndia } from "../format.js";
import { choice, live, make, section, table } from "../dom.js";
import { calmly, isLive } from "../live.js";
import { quote, readShare, save, saved, store } from "../store.js";
import { addPractice } from "./practice.js";
import { scoreFact } from "./quant.js";
import { star } from "./shares.js";

const SPANS = { 22: "1 month", 66: "3 months", 125: "6 months", 250: "1 year" };
const ENOUGH_TRADES = 500;              // fewer past trades than this is too few to judge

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
  if (chance < 0.45) return "A loss is more likely than a profit.";
  if (chance > 0.55) return "A profit is more likely than a loss.";
  return "That is close to a coin flip.";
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

/** The outcome of one trade, set out like a contract note. */
function slip(file, line, { amount, hold }) {
  const { chance, bad, middle, good, targets, sure } = file.holds[hold], { cost, holds, report } = store.setup;
  const past = report.holds[hold].by_chance.find(group => group.low <= chance && chance < group.high);
  const split = make("div.split", make("i"), make("i"));
  split.firstChild.style.width = percent(chance, 1);
  const done = make("p.note", { role: "status" });
  const practise = make("button.solid", { type: "button", onclick: () => {
    addPractice({ symbol: line.symbol, amount, hold, price: line.price, when: store.market.updated, chance });
    done.replaceChildren(`Added at ${price(line.price)}. `, make("a", { href: "#/practice" }, "See your practice trades"));
  } }, "Try it with pretend money");

  const average = ({ target, chance: reach, missed }) => reach * target + (1 - reach) * missed;
  const chanceBar = value => { const fill = make("i"); fill.style.width = percent(value); return make("span.chance-bar", fill, make("b", percent(value))); };
  const sureAverage = 0.95 * sure.target + 0.05 * sure.missed;
  return [
    make("div.slip",
      make("div", make("p.huge", percent(chance)), make("p", make("b", "chance of a profit. "), verdict(chance)), split,
        make("p.note", past && past.trades >= ENOUGH_TRADES
          ? `In the test years, ${percent(past.happened)} of the ${count(past.trades)} trades with a score like this made a profit.`
          : "Too few trades in the test years had a score like this to judge it.")),
      make("div",
        make("p", `Buy ${rupees(amount)} of ${shortName(line.name)} ${file.unfinished || marketHours().open ? "at today’s opening price" : "when the market next opens"}, sell ${holds[hold]} later. 8 in 10 trades like this should end inside this range:`),
        reachBar(amount * bad, amount * middle, amount * good, signedRupees),
        make("p.note", `About ${rupees(amount * cost)} of costs is already taken off.`), practise, done)),
    section("What if you sell early, at a target?",
      table(["Sell when you are up", "Chance of getting there", "If it never does", "Average trade"], targets.map(row => [
        `${percent(row.target)} (${rupees(amount * row.target)})`, chanceBar(row.chance),
        signedRupees(amount * row.missed), make(`b.${direction(average(row))}`, signedRupees(amount * average(row)))]), "targets"),
      make("p.note", sure.target > 0
        ? `Want a 95% chance? Then the target can be only ${rupees(amount * sure.target)}. The 1 trade in 20 that misses loses about ${rupees(-amount * sure.missed)}, so the average trade still ${sureAverage < 0 ? "loses" : "makes"} ${rupees(Math.abs(amount * sureAverage))}. Winning often is not the same as making money.`
        : `No target has a 95% chance here. In ${holds[hold]}, even a tiny gain is missed more than 1 time in 20 once costs are paid.`)),
  ];
}

export default async function share(symbol, signal) {
  const line = quote(symbol);
  if (!line) return ["Not found", make("h1", "No such share"), make("p", "Pick one from the ", make("a", { href: "#/shares" }, "list of shares"), ".")];
  const [file, score] = await Promise.all([readShare(symbol), scoreFact(`${symbol}.NS`)]), trade = saved("trade", { amount: 10000, hold: 10 });
  let span = saved("span", 125);
  const chart = make("div"), result = make("div", { "aria-live": "polite" });

  const drawChart = () => {
    const { bad, middle, good } = file.holds[trade.hold], { cost } = store.setup;
    chart.replaceChildren(candles(file, span, { hold: Number(trade.hold), bad: bad + cost, middle: middle + cost, good: good + cost }));
  };
  const drawResult = () => result.replaceChildren(...slip(file, line, trade).flat());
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
        choice("Keep it for", store.setup.holds, trade.hold, value => { trade.hold = Number(value); save("trade", trade); drawChart(); drawResult(); })),
      warning, result),
    make("p.note", `Chances use prices up to the close on ${longDay(file.unfinished || file.onlyPrice ? file.dates.at(-2) : file.dates.at(-1))}. They change once a day.`)];
}
