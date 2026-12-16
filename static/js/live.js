// Live prices, straight from Yahoo Finance to the browser while the page is open.
// If the stream is not available, the page simply keeps the prices from the last update.
import { change, direction, level, money, price, rupees } from "./format.js";
import { store } from "./store.js";

const ADDRESS = "wss://streamer.finance.yahoo.com/?version=2";
const FIELDS = { 1: "symbol", 2: "price", 3: "time", 8: "day", 10: "high", 11: "low", 15: "open" };
const GOLD_TOKEN = "PAXG-USD";      // a token backed by real gold that trades all day, so gold can move between updates

/** Yahoo packs each price as "protobuf": a list of (field number and type, value). */
export function unpack(text) {
  const bytes = Uint8Array.from(atob(text), letter => letter.charCodeAt(0)), view = new DataView(bytes.buffer), out = {};
  let at = 0;
  const number = () => {
    let total = 0, size = 1, byte;
    do { byte = bytes[at++]; total += (byte & 127) * size; size *= 128; } while (byte & 128);
    return total;
  };
  while (at < bytes.length) {
    const key = number(), name = FIELDS[Math.floor(key / 8)], type = key % 8;
    let value;
    if (type === 0) value = number();
    else if (type === 1) at += 8;
    else if (type === 2) { const size = number(); value = new TextDecoder().decode(bytes.slice(at, at + size)); at += size; }
    else if (type === 5) { value = view.getFloat32(at, true); at += 4; }
    else break;
    if (name) out[name] = name === "time" ? value / 2 : value;
  }
  return out;
}

let socket = null, wait = 2000, lastShareTick = 0, changedSince = false;
export const isLive = () => Date.now() - lastShareTick < 90_000;
/** True if any share moved since this was last asked. */
export function sharesMoved() { const answer = changedSince; changedSince = false; return answer; }

const calm = matchMedia("(prefers-reduced-motion: reduce)");
function show(symbol, texts, way) {
  for (const node of document.querySelectorAll(`[data-live="${CSS.escape(symbol)}"]`)) {
    const text = texts[node.dataset.show];
    if (text === undefined || node.textContent === text) continue;
    node.textContent = text;
    if (node.dataset.show === "day") node.className = direction(texts.value);
    if (way && !calm.matches) node.animate([{ backgroundColor: `var(--map-${way})` }, { backgroundColor: "transparent" }], { duration: 900 });
  }
}

/** Wraps an action so that a burst of prices runs it at most once every few milliseconds. */
export function calmly(action, pause) {
  let timer = null;
  return () => { timer ??= setTimeout(() => { timer = null; action(); }, pause); };
}

const followed = new Map();         // companies from the worldwide list that are on screen now
const tell = (what, symbols) => { if (socket?.readyState === 1 && symbols.length) socket.send(JSON.stringify({ [what]: symbols })); };

/** Also listens to these companies from the worldwide list, until the page is left. */
export function follow(companies, signal) {
  if (signal.aborted) return;
  const symbols = companies.map(company => company.symbol);
  for (const company of companies) followed.set(company.symbol, company);
  tell("subscribe", symbols);
  signal.addEventListener("abort", () => {
    for (const symbol of symbols) followed.delete(symbol);
    tell("unsubscribe", symbols.filter(symbol => !store.market.shares.some(share => `${share.symbol}.NS` === symbol)));
  }, { once: true });
}

/** Yahoo sends British prices in pence, and so on, so the price is divided by the coins in one unit of money. */
function receiveCompany(company, tick) {
  const now = tick.price / company.coins, before = company.price;
  if (!(Math.abs(now / before - 1) < 0.5) || !Number.isFinite(tick.day)) return null;
  newest[tick.symbol] = tick.time;
  company.price = now;
  company.day = tick.day > -75 && tick.day < 150 ? tick.day / 100 : null;        // beyond that, Yahoo has mixed up old and new shares
  show(tick.symbol, { money: money(now, company.currency), day: change(company.day), value: company.day }, now > before ? "up" : now < before ? "down" : "");
  return tick.symbol;
}

const newest = {};                  // the time of the last price for each symbol

/** Puts one new price into the app's data and on the screen. Odd prices are ignored. */
export function receive(tick) {
  const { market } = store, name = tick.symbol?.replace(/\.NS$/, "");
  if (!market || !(tick.price > 0)) return null;
  if (tick.time <= newest[tick.symbol]) return null;        // after the close, Yahoo keeps repeating old prices
  if (tick.symbol === GOLD_TOKEN) {
    const { gold } = market, ratio = tick.price / gold.token;
    if (!(Math.abs(ratio - 1) < 0.05)) return null;
    newest[tick.symbol] = tick.time;
    const before = gold.price - gold.change, now = gold.settled * ratio, way = now > gold.price ? "up" : now < gold.price ? "down" : "";
    Object.assign(gold, { price: now, change: now - before, day: now / before - 1 });
    show("gold", { rupees: rupees(now), day: change(gold.day), value: gold.day }, way);
    return "gold";
  }
  const company = followed.get(tick.symbol), seen = company && receiveCompany(company, tick);
  const index = market.indexes.find(one => one.symbol === tick.symbol), share = index || market.shares.find(one => one.symbol === name);
  const before = share && (index ? share.value : share.price);
  if (!share || !(Math.abs(tick.price / before - 1) < 0.25) || !Number.isFinite(tick.day)) return seen || null;
  newest[tick.symbol] = tick.time;                          // only now, so that one bad price cannot block the good ones
  share.day = tick.day / 100;
  if (index) index.value = tick.price;
  else {
    share.price = tick.price;
    lastShareTick = Date.now();
    changedSince ||= tick.price !== before;
  }
  show(share.symbol, { price: price(tick.price), level: level(tick.price), day: change(share.day), value: share.day }, tick.price > before ? "up" : tick.price < before ? "down" : "");
  return share.symbol;
}

/** Opens the stream and keeps it open while the page is visible. onPrice(symbol, tick) is called for every new price. */
export function goLive(onPrice) {
  if (socket || document.hidden) return;
  socket = new WebSocket(ADDRESS);
  socket.onopen = () => {
    wait = 2000;
    const { indexes, shares } = store.market;
    socket.send(JSON.stringify({ subscribe: [GOLD_TOKEN, ...indexes.map(index => index.symbol), ...shares.map(share => `${share.symbol}.NS`), ...followed.keys()] }));
  };
  socket.onmessage = event => {
    try {
      const tick = unpack(JSON.parse(event.data).message), symbol = receive(tick);
      if (symbol) onPrice(symbol, tick);
    } catch (error) { console.error(error); }
  };
  socket.onclose = () => {
    socket = null;
    setTimeout(() => goLive(onPrice), wait);               // try again, waiting longer each time
    wait = Math.min(wait * 2, 120_000);
  };
}

/** Saves battery and data: the stream stops a minute after the page is hidden, and starts again when it is back. */
export function followVisibility(onPrice) {
  let timer;
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (document.hidden) timer = setTimeout(() => socket?.close(), 60_000);
    else goLive(onPrice);
  });
}
