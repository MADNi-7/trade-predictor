// The front page: what happened today, in one look.
import { change, direction, level, longDay, ofHundred, percent, price, rupees, shortName, time, todayInIndia, weekday, weekdaysAfter } from "../format.js";
import { live, make, section, table } from "../dom.js";
import { quote, store } from "../store.js";
import { whyGoldMoved } from "./gold.js";

const shareLink = symbol => make("a", { href: `#/share/${encodeURIComponent(symbol)}` }, shortName(quote(symbol).name));

function headline(shares, open) {
  const all = shares.length, rose = shares.filter(share => share.day > 0).length, fell = shares.filter(share => share.day < 0).length;
  const now = open ? " so far" : "";
  if (rose >= all * 0.75) return `A strong day${now}: ${rose} of ${all} shares are up`;
  if (fell >= all * 0.75) return `A weak day${now}: ${fell} of ${all} shares are down`;
  if (rose >= all * 0.58) return `More shares up than down${now}: ${rose} of ${all}`;
  if (fell >= all * 0.58) return `More shares down than up${now}: ${fell} of ${all}`;
  return `A mixed day${now}: ${rose} shares up, ${fell} down`;
}

/** Every share as a tile, from the biggest rise to the biggest fall. Stronger colour means a bigger move. */
function marketMap(shares) {
  return make("div.map", shares.map(share => {
    const tile = make(`a.${share.day < 0 ? "down" : "up"}`, { href: `#/share/${encodeURIComponent(share.symbol)}`, title: shortName(share.name) },
      make("b", share.symbol), live(share.symbol, "day", change(share.day)));
    tile.style.setProperty("--strength", `${Math.round(12 + Math.min(1, Math.abs(share.day) / 0.03) * 88)}%`);
    return tile;
  }));
}

const movers = shares => table(["Share", "Price", "Today"], shares.map(share =>
  [shareLink(share.symbol), live(share.symbol, "price", price(share.price)), live(share.symbol, "day", change(share.day), direction(share.day))]));

/** Chances of a fall and of a jump, back to back, so it is clear that jumpy shares go both ways. */
export function jumpList() {
  const { list } = store.market, jump = percent(store.setup.jump), test = store.setup.report.day;
  const [next] = weekdaysAfter(list.after, 1), when = next === todayInIndia() ? "today" : `on ${weekday(next)}`;
  const bar = (side, value) => {
    const fill = make("i");
    fill.style.width = `${value * 200}%`;                   // the bars are full at 50%
    return make(`span.half.${side}`, fill, make("b", percent(value)));
  };
  return section(`Could jump ${when}`,
    make("div.both.heads", { "aria-hidden": "true" }, make("small", `Could fall ${jump}`), make("small", `Could rise ${jump}`)),
    make("ul.jumps", list.shares.map(share => make("li",
      make("div", shareLink(share.symbol), share.best_today === null ? null : make("small", `highest today ${change(share.best_today)}`)),
      make("div.both", { role: "img", "aria-label": `${percent(share.dropped)} chance of falling ${jump}, ${percent(share.jumped)} chance of rising ${jump}` },
        bar("down", share.dropped), bar("up", share.jumped))))),
    make("p.note", `These shares move more than others, but down as easily as up. In our test, shares on this list rose ${jump} or more on ${ofHundred(test.list.jumped)} days, and any share on ${ofHundred(test.all.jumped)}. `,
      make("a", { href: "#/record" }, "See how it has done")));
}

export default function today() {
  const { shares, indexes, gold, open, updated } = store.market;
  const sorted = [...shares].sort((a, b) => b.day - a.day), nifty = indexes[0];
  return ["Today",
    make("div.lead", make("p.dateline", `${longDay(updated.slice(0, 10))}, prices at ${time(updated)}`),
      make("h1", headline(shares, open)),
      make("p", `${nifty.name} is ${nifty.day < 0 ? "down" : "up"} ${percent(Math.abs(nifty.day), 1)} at ${level(nifty.value)}. `,
        shareLink(sorted[0].symbol), ` gained the most and `, shareLink(sorted.at(-1).symbol), " lost the most.")),
    marketMap(sorted),
    make("div.columns",
      section("Rose the most", movers(sorted.slice(0, 5))),
      section("Fell the most", movers(sorted.slice(-5).reverse())),
      jumpList()),
    section("Gold", make("div.gold-line",
      make("p.big", live("gold", "rupees", rupees(gold.price)), make("small", " for 10 grams of 24 carat, all India")),
      make("p", make(`b.${direction(gold.change)}`, `${gold.change < 0 ? "Down" : "Up"} ${rupees(Math.abs(gold.change))}`),
        ` since the last 5 pm price. ${whyGoldMoved(gold.causes)} `, make("a", { href: "#/gold" }, "Gold page"))))];
}
