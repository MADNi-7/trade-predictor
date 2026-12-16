// The list of all shares: a full table on its own page, and a narrow list beside every page on wide screens.
import { change, direction, percent, price, shortName } from "../format.js";
import { live, make } from "../dom.js";
import { isStarred, save, saved, store, toggleStar } from "../store.js";
import { searchWorld, whichShares } from "./world.js";

const COLUMNS = { day: "Today", week: "1 week", month: "1 month", year: "1 year", chance: "Chance of profit" };
const valueOf = (share, column) => (column === "chance" ? share.chance[10] : column === "name" ? shortName(share.name).toLowerCase() : share[column]);
const matches = (share, words) => `${share.symbol} ${share.name} ${share.sector}`.toLowerCase().includes(words.trim().toLowerCase());

export function star(symbol) {
  const on = isStarred(symbol);
  return make("button.star", { type: "button", "aria-pressed": on, title: on ? "Remove from your list" : "Add to your list",
    "aria-label": `${on ? "Remove" : "Add"} ${symbol} ${on ? "from" : "to"} your list`, onclick: () => toggleStar(symbol) }, on ? "★" : "☆");
}

const searchBox = (words, onInput) => make("input.search", { type: "search", value: words, placeholder: "Search shares", "aria-label": "Search shares", oninput: event => onInput(event.target.value) });

const nothing = (starredOnly, words) => make("p.empty", starredOnly ? "Your list is empty. Tap the star beside a share to keep it here."
  : ["None of these 80 shares matches that. ", searchWorld("Search companies worldwide", () => words)]);

// ---------- The page ----------
let words = "", sector = "", sort = { column: "day", down: true };

export default function shares() {
  const body = make("tbody"), holder = make("div.wide"), counter = make("p.note");
  const headings = make("tr");

  const draw = () => {
    const starredOnly = saved("starredOnly", false);
    const found = store.market.shares.filter(share => matches(share, words) && (!sector || share.sector === sector) && (!starredOnly || isStarred(share.symbol)));
    const way = sort.down ? -1 : 1;
    found.sort((a, b) => (valueOf(a, sort.column) > valueOf(b, sort.column) ? way : -way));

    const heading = (column, text) => make("th", { scope: "col", className: column === sort.column ? "chosen" : "", "aria-sort": column === sort.column ? (sort.down ? "descending" : "ascending") : "none" },
      make("button", { type: "button", onclick: () => { sort = { column, down: column === sort.column ? !sort.down : column !== "name" }; draw(); } }, text, column === sort.column && (sort.down ? " ↓" : " ↑")));
    headings.replaceChildren(heading("name", "Share"), make("th", { scope: "col" }, "Price"), ...Object.entries(COLUMNS).map(([column, text]) => heading(column, text)));
    body.replaceChildren(...found.map(share => make("tr",
      make("th", { scope: "row" }, make("div.name", star(share.symbol), make("a", { href: `#/share/${encodeURIComponent(share.symbol)}` }, shortName(share.name), make("small", share.symbol)))),
      make("td", live(share.symbol, "price", price(share.price))),
      Object.keys(COLUMNS).map(column => make("td", { className: `${column === sort.column ? "chosen " : ""}${column === "chance" || column === "day" ? "" : direction(share[column])}` },
        column === "chance" ? percent(share.chance[10]) : column === "day" ? live(share.symbol, "day", change(share.day), direction(share.day)) : change(share[column]))))));
    holder.replaceChildren(found.length ? make("table.shares", make("thead", headings), body) : nothing(starredOnly, words));
    counter.textContent = `${found.length} of ${store.market.shares.length} shares. “Chance of profit” is for a 2-week trade after costs.`;
    starred.setAttribute("aria-pressed", starredOnly);
  };

  const sectors = [...new Set(store.market.shares.map(share => share.sector))].sort();
  const starred = make("button.toggle", { type: "button", onclick: () => { save("starredOnly", !saved("starredOnly", false)); draw(); } }, "★ Your list");
  const pick = (label, options, value, onChange) => make("label.pick", make("span", label), make("select", { onchange: event => onChange(event.target.value) },
    options.map(([key, text]) => make("option", { value: key, selected: key === value }, text))));
  const filters = make("div.filters", searchBox(words, text => { words = text; draw(); }), starred,
    pick("Sector", [["", "All sectors"], ...sectors.map(name => [name, name])], sector, value => { sector = value; draw(); }),
    make("div.phone-only", pick("Show", Object.entries(COLUMNS), sort.column, value => { sort = { column: value, down: true }; draw(); })));
  draw();
  return ["Shares", make("h1", "Shares"), whichShares("shares"), filters, holder, counter];
}

// ---------- The narrow list ----------
let railWords = "";

export function rail(chosen) {
  const list = make("ul"), starred = make("button.toggle", { type: "button", onclick: () => { save("starredOnly", !saved("starredOnly", false)); draw(); } }, "★ Your list");
  const draw = () => {
    const starredOnly = saved("starredOnly", false);
    const found = store.market.shares.filter(share => matches(share, railWords) && (!starredOnly || isStarred(share.symbol)));
    list.replaceChildren(...found.map(share => make("li", make("a", { href: `#/share/${encodeURIComponent(share.symbol)}`, "aria-current": share.symbol === chosen ? "page" : "false" },
      make("strong", share.symbol), live(share.symbol, "price", price(share.price)), make("small", shortName(share.name)), live(share.symbol, "day", change(share.day), direction(share.day))))));
    if (!found.length) list.replaceChildren(make("li", nothing(starredOnly, railWords)));
    starred.setAttribute("aria-pressed", starredOnly);
  };
  draw();
  return [make("div.rail-top", searchBox(railWords, text => { railWords = text; draw(); }), starred), list,
    make("p.more", searchWorld("Search companies worldwide", () => railWords))];
}
