// Checks the live website like a careful visitor, and fails if something is wrong.
// GitHub runs it twice on every market day and emails you when it fails: see .github/workflows/check.yml
//
// Run it yourself:  node check_site.mjs

import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SITE = "https://madni-7.github.io/trade-predictor/";
const FILES = ["", "style.css", "js/main.js", "js/live.js", "js/sure.js", "js/pages/share.js", "js/pages/world.js", "js/pages/company.js", "js/pages/quant.js", "js/pages/gold.js", "sw.js", "manifest.webmanifest"];
const LISTEN_FOR = 60_000;          // how long to wait for live prices
const ENOUGH_SHARES = 10;           // at least this many shares should move in that time
const GOLD_FUND = "GOLDBEES.NS";    // a fund that holds gold in India, so its price includes the real import duty

/** Everything that looks wrong, in plain words. An empty list means all is well. */
export function findProblems({ missing, market, gold, setup, world, quant, open, ticks, fund, now }) {
  const problems = missing.map(name => `This file is not online: ${name || "the front page"}`);
  if (!market || !gold || !setup) return [...problems, "The price files could not be read, so nothing else was checked."];

  const hours = (now - new Date(market.updated)) / 36e5, limit = open ? 3 : 14;
  if (hours > limit) problems.push(`Prices are ${hours.toFixed(1)} hours old. Open the Actions tab and look at "Update website".`);

  if (market.shares.length < 72) problems.push(`Only ${market.shares.length} of 80 shares are on the site.`);
  const odd = market.shares.filter(share => !(share.price > 0) || !(Math.abs(share.day) < 0.25)
    || Object.values(share.chance).some(chance => !(chance > 0 && chance < 1)));
  if (odd.length) problems.push(`These shares have impossible numbers: ${odd.map(share => share.symbol).join(", ")}`);
  if (market.list.shares.length !== 5) problems.push(`The daily list has ${market.list.shares.length} shares instead of 5.`);
  if (!(gold.price > 30_000 && gold.price < 600_000)) problems.push(`The gold price looks wrong: ${gold.price}`);

  const upsideDown = Object.values(gold.holds).some(({ ranges }) => Object.values(ranges).some(([bad, good]) => !(bad < good)));
  if (upsideDown) problems.push("The price range for gold is upside down. The saved model does not fit the code.");

  if (!world) problems.push("The list of companies worldwide is not online.");
  else {
    const age = (now - new Date(world.updated)) / 36e5;
    if (age > 30) problems.push(`The list of companies worldwide is ${Math.round(age)} hours old. It should be made twice a day: look at "Update website" in the Actions tab.`);
    if (world.companies.length < 35_000) problems.push(`Only ${world.companies.length} companies are on the worldwide list.`);
  }

  if (!quant) problems.push("The quant scores are not online.");
  else {
    const age = (now - new Date(quant.newest.saved)) / 864e5;
    if (age > 5) problems.push(`The quant scores are ${Math.floor(age)} days old. They should be new after every market day.`);
    if (quant.newest.shares.length < 800) problems.push(`Only ${quant.newest.shares.length} shares have a quant score.`);
    const worth = quant.portfolio.history.map(row => row[1]), jump = worth.slice(1).find((value, i) => Math.abs(value / worth[i] - 1) > 0.12);
    if (jump) problems.push(`The pretend portfolio moved more than 12% in one day, to ${jump} rupees. A share split was probably missed.`);
  }

  const shift = dutyShift(gold.history, fund);
  if (Math.abs(shift) > 0.04) {
    problems.push(`Gold in India has moved ${(shift * 100).toFixed(1)}% away from the calculated price. Import duty has probably changed: check the news and add a line to DUTY in gold.py.`);
  }
  if (open && ticks.shares.size < ENOUGH_SHARES) {
    problems.push(`Live prices came for only ${ticks.shares.size} shares in a minute. The site still works with prices from its last update.`);
  }
  return problems;
}

/**
 * How far the Indian gold fund has drifted from our calculated price: the last 3 days compared with the 20 before.
 * Normally this is close to zero. A change in import duty moves the fund but not our calculation.
 */
export function dutyShift(history, fund) {
  const ours = new Map(history), ratios = fund.filter(([day]) => ours.has(day)).map(([day, price]) => price / ours.get(day)).slice(-23);
  if (ratios.length < 23) return 0;
  const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  return middle(ratios.slice(-3)) / middle(ratios.slice(0, 20)) - 1;
}

/** Reads a file of the website. One failed answer proves nothing, so it asks three times. */
export async function read(name, pauses = [4000, 15000, 0]) {
  for (const pause of pauses) {
    try {
      const reply = await fetch(`${SITE}${name}?check=${Date.now()}`);
      if (reply.ok) return reply;
    } catch { /* ask again */ }
    await new Promise(done => setTimeout(done, pause));
  }
  return null;
}
const readJson = async name => (await read(`api/${name}.json`))?.json().catch(() => null);

async function chart(symbol, range) {
  const reply = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`, { headers: { "User-Agent": "Mozilla/5.0" } });
  return (await reply.json()).chart.result[0];
}

const indianDay = date => date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** The market is open if NIFTY 50 has traded in the last half hour. This also takes care of holidays. */
async function marketIsOpen(now) {
  return now / 1000 - (await chart("^NSEI", "1d")).meta.regularMarketTime < 1800 && indianMinutes(now) < 15 * 60 + 30;
}
function indianMinutes(now) {
  const [hour, minute] = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }).split(":").map(Number);
  return hour * 60 + minute;
}

async function fundPrices() {
  const { timestamp, indicators } = await chart(GOLD_FUND, "3mo"), close = indicators.quote[0].close;
  return timestamp.map((time, i) => [indianDay(new Date(time * 1000)), close[i]]).filter(([, price]) => price);
}

/** Listens to the same stream as the website, and unpacks it with the website's own code. */
async function listen(market) {
  globalThis.matchMedia ??= () => ({ matches: true });        // live.js asks the browser this, and there is no browser here
  const { unpack } = await import("./static/js/live.js");
  const ticks = { all: 0, shares: new Set(), others: new Set() };
  await new Promise(done => {
    const socket = new WebSocket("wss://streamer.finance.yahoo.com/?version=2");
    socket.onopen = () => socket.send(JSON.stringify({ subscribe: ["PAXG-USD", ...market.indexes.map(index => index.symbol), ...market.shares.map(share => `${share.symbol}.NS`)] }));
    socket.onmessage = event => {
      const { symbol } = unpack(JSON.parse(event.data).message);
      ticks.all += 1;
      (symbol.endsWith(".NS") ? ticks.shares : ticks.others).add(symbol);
    };
    socket.onerror = done;
    setTimeout(() => { socket.close(); done(); }, LISTEN_FOR);
  });
  return ticks;
}

async function main() {
  const now = new Date(), missing = [];
  for (const name of FILES) if (!await read(name)) missing.push(name);
  const [market, gold, setup, world, quant, open, fund] = await Promise.all([readJson("market"), readJson("gold"), readJson("setup"), readJson("world/world"), readJson("quant"), marketIsOpen(now), fundPrices()]);
  const ticks = market ? await listen(market) : { all: 0, shares: new Set(), others: new Set() };
  const problems = findProblems({ missing, market, gold, setup, world, quant, open, ticks, fund, now });

  const report = [
    problems.length ? `**${problems.length} problem${problems.length > 1 ? "s" : ""} found**` : "**All is well**", "",
    ...problems.map(problem => `- ${problem}`), problems.length ? "" : null,
    `- Market: ${open ? "open" : "closed, so live share prices were not expected"}`,
    market && `- Prices updated: ${market.updated}, ${market.shares.length} shares`,
    world && `- Companies worldwide: ${world.companies.length}, list made ${world.updated}`,
    quant && `- Quant scores: ${quant.newest.shares.length}, after ${quant.newest.day}. Pretend portfolio: ${quant.portfolio.history.at(-1)?.[1] ?? quant.portfolio.start_money} rupees`,
    `- Live prices in ${LISTEN_FOR / 1000} seconds: ${ticks.all} in all, for ${ticks.shares.size} shares and ${[...ticks.others].join(", ") || "nothing else"}`,
    gold && `- Gold: ${Math.round(gold.price)} rupees for 10 grams, ${(dutyShift(gold.history, fund) * 100).toFixed(1)}% away from its usual distance to the Indian gold fund`,
  ].filter(line => line !== null && line !== undefined && line !== false).join("\n");
  console.log(report.replaceAll("**", ""));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
  process.exit(problems.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
