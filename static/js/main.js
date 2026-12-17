// Starts the app, shows the right page for the address, and keeps prices fresh.
import { change, day, direction, level, marketHours, percent, rupees, time, todayInIndia, weekday, weekdaysAfter } from "./format.js";
import { live, make } from "./dom.js";
import { followVisibility, goLive, isLive, sharesMoved } from "./live.js";
import { refresh, save, start, store } from "./store.js";
import about from "./pages/about.js";
import company from "./pages/company.js";
import gold from "./pages/gold.js";
import practice from "./pages/practice.js";
import quant from "./pages/quant.js";
import record from "./pages/record.js";
import share from "./pages/share.js";
import shares, { rail } from "./pages/shares.js";
import tips from "./pages/tips.js";
import today from "./pages/today.js";
import world from "./pages/world.js";

const PAGES = { "": today, shares, share, world, company, tips, quant, gold, practice, record, about };
const UNDER_SHARES = ["share", "world", "company"];              // pages that belong to "Shares" in the menu
const $ = id => document.getElementById(id);
const address = () => location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);

let turn = 0;                       // so that a slow page never replaces a newer one
let leaving = new AbortController(); // tells the old page to stop listening for prices

async function showPage({ stay = false } = {}) {
  const mine = ++turn, [name, detail] = address(), from = scrollY;
  leaving.abort();
  leaving = new AbortController();
  for (const link of document.querySelectorAll(".menu a")) {
    const target = link.hash.replace(/^#\/?/, "");
    link.setAttribute("aria-current", target === name || (target === "shares" && UNDER_SHARES.includes(name)) ? "page" : "false");
  }
  $("rail").replaceChildren(...rail(name === "share" ? detail : null));
  let title, content;
  try {
    [title, ...content] = await (PAGES[name] || today)(detail, leaving.signal);
  } catch (error) {
    console.error(error);
    [title, content] = ["Problem", [make("h1", "These prices did not load"), make("p", "Please check your internet connection and try again."),
      make("button.solid", { type: "button", onclick: () => showPage() }, "Try again")]];
  }
  if (mine !== turn) return;
  document.title = `${title} | Bhaav`;
  $("page").replaceChildren(...content);
  scrollTo(0, stay ? from : 0);
}

function showFrame() {
  const { indexes, gold: goldPrice } = store.market;
  const moved = (symbol, by) => live(symbol, "day", change(by), direction(by));
  $("ticker").replaceChildren(
    ...indexes.map(index => make("span", `${index.name} `, live(index.symbol, "level", level(index.value)), " ", moved(index.symbol, index.day))),
    make("a", { href: "#/gold" }, "Gold, 10 g ", live("gold", "rupees", rupees(goldPrice.price)), " ", moved("gold", goldPrice.day)),
    make("span", "Dollar ", make("b", `₹${level(goldPrice.dollar)}`)));
  showStatus();
}

function showStatus() {
  const { updated } = store.market, hours = marketHours(), old = (Date.now() - new Date(updated)) / 36e5;
  $("status").classList.toggle("live", isLive() && hours.open);
  $("status").textContent = hours.open ? (isLive() ? "Live, NSE open until 3:30 pm" : "NSE open until 3:30 pm")
    : `NSE closed, opens ${hours.opensToday ? "today" : weekday(weekdaysAfter(todayInIndia(), 1)[0])} 9:15 am`;
  $("updated").textContent = `Prices from ${day(updated.slice(0, 10), { day: "numeric", month: "long" })}, ${time(updated)}.${
    old > 26 ? " They are old: the automatic update may have stopped." : old > 3 && hours.open ? ` They are ${Math.floor(old)} hours old, because an update is late.` : ""}`;
}

function showTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("theme").textContent = dark ? "Light" : "Dark";
  $("theme").setAttribute("aria-label", `Switch to the ${dark ? "light" : "dark"} theme`);
}

$("theme").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  save("theme", theme);
  showTheme();
});
addEventListener("hashchange", () => { if (store.market) showPage(); });        // before that, the first page is still on its way
addEventListener("starschange", () => showPage({ stay: true }));
addEventListener("keydown", event => {                         // "/" jumps to the search box, as on trading sites
  if (event.key !== "/" || event.target.closest("input, select, textarea")) return;
  const search = [...document.querySelectorAll(".search")].find(box => box.offsetParent);
  if (search) { event.preventDefault(); search.focus(); }
});

async function lookForNewPrices() {
  try {
    if (await refresh()) {
      // The worldwide pages do not use these files, so they stay as they are, with the words typed there.
      if (["world", "company", "quant", "tips"].includes(address()[0])) $("rail").replaceChildren(...rail(null));
      else await showPage({ stay: true });
    }
  } catch (error) {
    console.error(error);                                      // keep the older prices on screen
  }
  showFrame();
}

showTheme();
start().then(() => {
  showFrame();
  setInterval(lookForNewPrices, 5 * 60 * 1000);
  const onPrice = symbol => dispatchEvent(new CustomEvent("price", { detail: symbol }));
  goLive(onPrice);
  followVisibility(onPrice);
  setInterval(() => {                                          // once a minute: the status line, and the order on the front page
    showStatus();
    if (sharesMoved() && address()[0] === "" && !$("page").contains(document.activeElement)) showPage({ stay: true });
  }, 60_000);
  return showPage();
}).catch(error => {
  console.error(error);
  $("page").replaceChildren(make("h1", "Prices did not load"), make("p", "Please check your internet connection."),
    make("button.solid", { type: "button", onclick: () => location.reload() }, "Try again"));
});

// The offline copy is an extra: if a browser does not allow it, everything else still works.
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
