// One company from the worldwide list. Bhaav makes no forecast here, because it was tested only on Indian shares.
import { candles } from "../charts.js";
import { bigRupees, change, count, day, direction, money, shortName, time } from "../format.js";
import { choice, live, make, section } from "../dom.js";
import { follow } from "../live.js";
import { read, readWorld, save, saved } from "../store.js";
import { scoreFact } from "./quant.js";
import { companyLink } from "./world.js";

const SPANS = { 22: "1 month", 66: "3 months", 125: "6 months", 260: "1 year" };
const ENDINGS = { one: "st", two: "nd", few: "rd", other: "th" }, order = new Intl.PluralRules("en", { type: "ordinal" });
const place = number => `${count(number)}${ENDINGS[order.select(number)]}`;

export default async function company(symbol, signal) {
  const { companies, countries, charts, rupees, updated } = await readWorld();
  const index = companies.findIndex(one => one.symbol === symbol), one = companies[index];
  if (!one) return ["Not found", make("h1", "No such company"), make("p", "Look for it in the ", make("a", { href: "#/world" }, "worldwide list"), ".")];
  if (companyLink(one).startsWith("#/share/")) location.replace(companyLink(one));          // this one has a forecast

  const inRupees = make("span"), showRupees = () => {
    const value = one.price * rupees[one.currency];
    inRupees.textContent = one.currency === "INR" ? "" : `About ${money(value > 100 ? Math.round(value) : value, "INR").replace(/\.00$/, "")}`;
  };
  showRupees();
  addEventListener("price", event => { if (event.detail === symbol) showRupees(); }, { signal });
  follow([one], signal);

  const atHome = companies.slice(0, index + 1).filter(other => other.country === one.country).length;
  const facts = [["Total value", bigRupees(one.value)], ["Place by size", `${place(index + 1)} in the world, ${place(atHome)} in its country`]];
  let chart = make("p.note", "Bhaav keeps charts for the 500 biggest companies in the world and the 500 biggest in India. ",
    make("a", { href: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`, rel: "noopener" }, "See this one on Yahoo Finance"));
  if (charts.has(symbol)) {
    const file = { ...await read(`world/charts/${encodeURIComponent(symbol)}`), name: one.name }, holder = make("div"), last = file.close.length - 1;
    let span = saved("companySpan", 125);
    const draw = () => holder.replaceChildren(candles(file, span, null, value => money(value, one.currency)));
    const since = days => file.close[last] / file.close[last - days] - 1;
    draw();
    chart = make("div", choice("Show", SPANS, span, value => { span = Number(value); save("companySpan", span); draw(); }), holder);

    const wholeYear = last > 230, periods = [["week", 5], ["month", 21], ["year", last]].filter(([name, days]) => (name === "year" ? wholeYear : last >= days));
    facts.push([`Lowest and highest ${wholeYear ? "in a year" : `since ${day(file.dates[0])}`}`, `${money(Math.min(...file.low), one.currency)} to ${money(Math.max(...file.high), one.currency)}`]);
    if (periods.length) facts.push([`Change in a ${periods.map(([name]) => name).join(", ")}`, make("span", periods.map(([, days]) => make(`b.${direction(since(days))}`, change(since(days)))))]);
  }

  const score = await scoreFact(symbol);
  if (score) facts.push(score);

  return [shortName(one.name),
    make("div.quote", make("div", make("h1", shortName(one.name)), make("p.dateline", `${symbol}, ${countries[one.country]}. Price in ${one.currency}.`)),
      make("div", make("p.big", live(symbol, "money", money(one.price, one.currency))), make("p", live(symbol, "day", change(one.day), direction(one.day)), " ", inRupees))),
    chart,
    make("dl.facts", facts.map(([name, value]) => make("div", make("dt", name), make("dd", value)))),
    section("No forecast for this company", make("p", `Bhaav’s chances of a profit were tested only on 80 large Indian companies. Using them anywhere else would be guessing. ${score ? "Its quant score only compares it with other Indian shares. " : ""}`,
      make("a", { href: "#/shares" }, "See the 80 with forecasts"))),
    make("p.note", `From the list made on ${day(updated.slice(0, 10))} at ${time(updated)}. The price moves live while its market is open. The total value comes from Yahoo and may be wrong for a few companies.`)];
}
