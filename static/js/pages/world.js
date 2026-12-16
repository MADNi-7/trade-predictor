// Every listed company in the world worth more than 1 crore rupees.
import { bigRupees, change, count, day, direction, money, shortName, time } from "../format.js";
import { choice, live, make } from "../dom.js";
import { follow } from "../live.js";
import { quote, readWorld } from "../store.js";

const SIZES = { all: ["All, from ₹1 crore", 0, Infinity], giant: ["Over ₹1 lakh crore", 1e5, Infinity], large: ["Over ₹10,000 crore", 1e4, Infinity],
  middle: ["Over ₹100 crore", 100, Infinity], small: ["Under ₹100 crore", 0, 100] };
const SORTS = { value: ["Biggest first", (a, b) => b.value - a.value], rise: ["Rose most today", (a, b) => b.day - a.day],
  fall: ["Fell most today", (a, b) => a.day - b.day], name: ["Name, A to Z", (a, b) => a.name.localeCompare(b.name)] };
// Names that people use but that are not in the company's own name.
const ALSO = { GOOGL: "google youtube", META: "facebook instagram whatsapp", SPCX: "spacex starlink", KO: "coke", PG: "p&g", "VOW3.DE": "vw", "0700.HK": "wechat",
  "ETERNAL.NS": "zomato blinkit", "HINDUNILVR.NS": "hul", "IDEA.NS": "vi", "RELIANCE.NS": "ril" };
const ROWS = 60;

const asked = { words: "", country: "", size: "all", sort: "value" };         // remembered while the app is open

/** Plain words with a space before each, so that "loreal" finds L'Oréal and "coca cola" finds Coca-Cola. */
const simple = text => ` ${text.normalize("NFD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase()}`.replace(/[^\p{L}\p{N}&]+/gu, " ");

/** Switches between the two lists of shares. */
export const whichShares = now => choice("Show", { shares: "80 with forecasts", world: "Whole world" }, now, value => { location.hash = `#/${value}`; });

/** A link that looks for the same words among all companies in the world. */
export const searchWorld = (text, words) => make("a", { href: "#/world", onclick: () => {
  Object.assign(asked, { words: words(), country: "", size: "all" });
  if (location.hash === "#/world") dispatchEvent(new Event("hashchange"));       // already there, so ask for the page again
} }, text);

/** Our 80 shares have a page with a forecast. All others have a simpler page. */
export const companyLink = company => {
  const ours = company.symbol.endsWith(".NS") && quote(company.symbol.slice(0, -3));
  return ours ? `#/share/${encodeURIComponent(ours.symbol)}` : `#/company/${encodeURIComponent(company.symbol)}`;
};

export default async function world(_, signal) {
  const { companies, countries, updated } = await readWorld();
  const body = make("tbody"), counter = make("p.note", { role: "status" }), more = make("button.plain", { type: "button" }, `Show ${ROWS} more`);
  let found = [], shown = 0;

  const addRows = () => {
    const next = found.slice(shown, shown + ROWS);
    body.append(...next.map(company => make("tr",
      make("th", { scope: "row" }, make("a", { href: companyLink(company) }, shortName(company.name), make("small", `${company.symbol}, ${countries[company.country]}`))),
      make("td", live(company.symbol, "money", money(company.price, company.currency)), make("br"), live(company.symbol, "day", change(company.day), direction(company.day))),
      make("td", bigRupees(company.value)))));
    shown += next.length;
    more.hidden = shown >= found.length;
    follow(next, signal);
  };
  more.onclick = addRows;

  const search = () => {
    const words = simple(asked.words).split(" ").filter(Boolean), [, least, most] = SIZES[asked.size];
    const key = company => (company.key ??= simple(`${company.symbol} ${company.name} ${ALSO[company.symbol] || ""}`));
    found = companies.filter(company => (!asked.country || company.country === asked.country) && company.value >= least && company.value < most
      && (!words.length || words.every(word => key(company).includes(word))));
    if (asked.sort !== "value") found.sort(SORTS[asked.sort][1]);          // the list already comes with the biggest first
    if (words.length) {                                                    // for "lic", LIC comes before Republic
      const begins = company => words.every(word => key(company).includes(` ${word}`));
      found = [...found.filter(begins), ...found.filter(company => !begins(company))];
    }
    body.replaceChildren();
    shown = 0;
    addRows();
    counter.textContent = found.length ? `${count(found.length)} ${found.length === 1 ? "company" : "companies"}.` : "No company matches that. Try part of the name, such as Tesla, Toyota or Tata.";
  };

  const menu = (name, options) => make("select", { onchange: event => {
    asked[name] = event.target.value;
    // Otherwise tiny shares that moved by a single coin would fill the top.
    if (name === "sort" && asked.size === "all" && ["rise", "fall"].includes(asked.sort)) size.value = asked.size = "large";
    search();
  } }, options.map(([key, text]) => make("option", { value: key, selected: key === asked[name] }, text)));
  const size = menu("size", Object.entries(SIZES).map(([key, [text]]) => [key, text]));
  const inCountry = {};
  for (const { country } of companies) inCountry[country] = (inCountry[country] || 0) + 1;
  const byName = Object.entries(countries).filter(([code]) => inCountry[code]).sort((a, b) => a[1].localeCompare(b[1]));
  let typing;
  const box = make("input.search", { type: "search", value: asked.words, placeholder: "Search any company", "aria-label": "Search any company",
    oninput: () => { clearTimeout(typing); typing = setTimeout(() => { asked.words = box.value; search(); }, 180); } });
  search();

  return ["World",
    make("h1", `${count(companies.length)} companies from ${byName.length} countries`),
    make("p.lead-text", "Every listed company Yahoo knows that is worth more than ₹1 crore. Each one is shown once, where it mainly trades."),
    whichShares("world"),
    make("div.filters", box,
      make("label.pick", make("span", "Country"), menu("country", [["", "All countries"], ...byName.map(([code, name]) => [code, `${name} (${count(inCountry[code])})`])])),
      make("label.pick", make("span", "Total value"), size),
      make("label.pick", make("span", "Sort"), menu("sort", Object.entries(SORTS).map(([key, [text]]) => [key, text])))),
    counter,
    make("div.wide", make("table.world", make("thead", make("tr", ["Company", "Price today", "Total value"].map(text => make("th", { scope: "col" }, text)))), body)),
    make("p", more),
    make("p.note", `The list was made on ${day(updated.slice(0, 10))} at ${time(updated)} and is made again twice a day. Prices on screen move live while their market is open, though some exchanges send them up to 20 minutes late. If a market is closed, you see its last trading day.`),
    make("p.note", "Total values come from Yahoo, and a few of them may be wrong. Yahoo has no list for some countries, such as the UAE, Vietnam and Pakistan.")];
}
