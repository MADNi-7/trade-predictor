// Pretend trades, kept only in this browser. No real money and no account.
import { change, day, direction, longDay, percent, price, rupees, shortName, signedRupees, weekdaysAfter } from "../format.js";
import { make, section, table } from "../dom.js";
import { calmly } from "../live.js";
import { quote, save, saved, store } from "../store.js";

export const addPractice = trade => save("practice", [{ ...trade, id: Date.now() }, ...saved("practice", [])]);

const shareLink = symbol => make("a", { href: `#/share/${encodeURIComponent(symbol)}` }, quote(symbol) ? shortName(quote(symbol).name) : symbol);
const resultOf = (trade, sold) => sold / trade.price - 1 - store.setup.cost;

export default function practice(_, signal) {
  const page = make("div");
  const draw = () => {
    const open = saved("practice", []), done = saved("practiceDone", []);
    const close = trade => {
      save("practice", open.filter(other => other.id !== trade.id));
      save("practiceDone", [{ ...trade, sold: quote(trade.symbol).price, soldOn: store.market.updated }, ...done]);
      draw();
    };
    if (!open.length && !done.length) {
      page.replaceChildren(make("p.lead-text", "Try a trade without risking anything. Open any share, choose an amount, and press “Try it with pretend money”. Bhaav then follows the real price and shows what you would have gained or lost after costs."),
        make("p", make("a.solid", { href: "#/shares" }, "Choose a share")));
      return;
    }
    const known = open.filter(trade => quote(trade.symbol));
    const paid = known.reduce((sum, trade) => sum + trade.amount, 0);
    const gain = known.reduce((sum, trade) => sum + trade.amount * resultOf(trade, quote(trade.symbol).price), 0);
    const wins = done.filter(trade => resultOf(trade, trade.sold) > 0).length, total = done.reduce((sum, trade) => sum + trade.amount * resultOf(trade, trade.sold), 0);

    page.replaceChildren(...[
      known.length && section("Still running",
        table(["Share", "Bought at", "Price now", "If sold now", "Sell by", ""], known.map(trade => {
          const now = quote(trade.symbol).price, result = resultOf(trade, now);
          return [make("div", shareLink(trade.symbol), make("small", `${rupees(trade.amount)} on ${day(trade.when.slice(0, 10))}, ${percent(trade.chance)} chance then`)), price(trade.price), price(now),
            make(`b.${direction(result)}`, `${signedRupees(trade.amount * result)} (${change(result)})`), longDay(weekdaysAfter(trade.when.slice(0, 10), trade.hold).at(-1)),
            make("button.plain", { type: "button", onclick: () => close(trade) }, "Sell")];
        }), "practice"),
        make("p.total", make("span", `${rupees(paid)} put in`), make("b", { className: direction(gain) }, `${signedRupees(gain)} after costs`))),
      done.length && section("Sold",
        table(["Share", "Bought at", "Sold at", "Result"], done.map(trade => {
          const result = resultOf(trade, trade.sold);
          return [make("div", shareLink(trade.symbol), make("small", `${rupees(trade.amount)}, sold on ${day(trade.soldOn.slice(0, 10))}`)), price(trade.price), price(trade.sold),
            make(`b.${direction(result)}`, `${signedRupees(trade.amount * result)} (${change(result)})`)];
        }), "practice"),
        make("p.total", make("span", `${wins} of ${done.length} made a profit`), make("b", { className: direction(total) }, signedRupees(total))),
        make("button.plain", { type: "button", onclick: () => { save("practiceDone", []); draw(); } }, "Clear sold trades")),
    ].filter(Boolean), make("p.note", "Saved only in this browser. Clearing your browsing data removes it."));
  };
  draw();
  addEventListener("price", calmly(draw, 2000), { signal });
  return ["Practice", make("h1", "Practice trades"), page];
}
