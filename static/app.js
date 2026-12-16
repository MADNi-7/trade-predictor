"use strict";

const $ = id => document.getElementById(id);
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const rupeesShort = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-IN");
const rupeesExact = value => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const percent = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`.replace("-", "−");
const signedPercent = (x, digits = 1) => (x > 0 ? "+" : "") + percent(x, digits);
const signedRupees = x => (x < 0 ? "−" : "+") + rupees.format(Math.abs(x));
const niceDate = (iso, parts = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${iso}T00:00`).toLocaleDateString("en-IN", parts);

let setup;               // shares, holding times, costs and test results
let shown = null;        // the trade on screen: {symbol, hold, amount}
const redraw = {};       // how to draw each chart again when the window changes size

const ENOUGH_TRADES = 500;  // fewer than this is too few to judge

/** make("p", {className: "quiet"}, "text", otherElement) */
function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function svg(tag, attributes = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function tile(label, value, note) {
  return make("div", {}, make("dt", {}, label), make("dd", {}, value), make("dd", { className: "note" }, note));
}

function table(headings, rows) {
  const line = (cells, tag) => make("tr", {}, ...cells.map(cell => make(tag, {}, cell)));
  return [make("thead", {}, line(headings, "th")), make("tbody", {}, ...rows.map(row => line(row, "td")))];
}

function tableView(headings, rows) {
  return make("details", {}, make("summary", {}, "Show the numbers as a table"),
    make("div", { className: "scroll" }, make("table", {}, ...table(headings, rows))));
}

/**
 * A line chart with an optional shaded range at the end.
 * chart = {dates, format, exact, lines: [{name, color, values}], range: {color, start, bad, middle, good}}
 */
function drawChart(box, chart) {
  const { dates, lines, range, format, exact = format } = chart;
  const width = box.clientWidth, height = 280;
  const narrow = width < 480;                               // on phones the lines get the room, not the labels
  const edge = { top: 12, right: narrow ? 10 : range ? 104 : 64, bottom: 26, left: narrow ? 52 : 64 };
  const last = dates.length - 1;
  const numbers = lines.flatMap(l => l.values.filter(v => v !== null)).concat(range ? [range.bad.at(-1), range.good.at(-1)] : []);
  const step = niceStep(Math.max(...numbers) - Math.min(...numbers));
  const low = Math.floor(Math.min(...numbers) / step) * step, high = Math.ceil(Math.max(...numbers) / step) * step;
  const x = i => edge.left + i / last * (width - edge.left - edge.right);
  const y = v => edge.top + (high - v) / (high - low) * (height - edge.top - edge.bottom);
  const path = (values, start = 0) => values.map((v, i) => v === null ? "" : `${x(i + start).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join("L");

  const picture = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, tabindex: 0, role: "img", "aria-label": chart.label });
  for (let v = low; v <= high + step / 2; v += step) {
    picture.append(svg("line", { x1: edge.left, x2: width - edge.right, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      svg("text", { x: edge.left - 8, y: y(v) + 4, "text-anchor": "end" }, format(v)));
  }
  const years = new Date(dates[last]) - new Date(dates[0]) > 800 * 864e5;
  let free = -Infinity;
  dates.forEach((date, i) => {
    const period = years ? 4 : 7;
    if (i && date.slice(0, period) !== dates[i - 1].slice(0, period) && x(i) > free && x(i) < width - edge.right - (narrow ? 0 : 10)) {
      picture.append(svg("text", { x: x(i), y: height - 6, "text-anchor": "middle" },
        niceDate(date, years ? { year: "numeric" } : { month: "short" })));
      free = x(i) + 48;
    }
  });

  if (range) {
    picture.append(svg("path", { d: `M${path(range.good, range.start)}L${path(range.bad, range.start).split("L").reverse().join("L")}Z`, fill: range.color, opacity: .14 }),
      svg("path", { d: `M${path(range.middle, range.start)}`, fill: "none", stroke: "var(--quiet)", "stroke-width": 1.5, "stroke-dasharray": "6 4" }));
  }
  for (const line of lines) {
    picture.append(svg("path", { d: `M${path(line.values)}`, fill: "none", stroke: line.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  }

  // Names or values at the right-hand end, skipping any that would overlap.
  const ends = range
    ? [["Good", range.good.at(-1)], ["Bad", range.bad.at(-1)], ["Middle", range.middle.at(-1)]].map(([n, v]) => [`${n} ${format(v)}`, v])
    : lines.map(l => [rupeesShort.format(l.values.at(-1)), l.values.at(-1)]);
  const used = [];
  for (const [text, v] of ends) {
    if (narrow || used.some(other => Math.abs(other - y(v)) < 15)) continue;
    used.push(y(v));
    picture.append(svg("text", { class: "name", x: width - edge.right + 8, y: y(v) + 4 }, text));
  }

  // A vertical line follows the pointer (or the arrow keys) and shows every value for that day.
  const cursor = svg("line", { y1: edge.top, y2: height - edge.bottom, stroke: "var(--line)", visibility: "hidden" });
  picture.append(cursor);
  let at = last;
  const show = (i, left, top) => {
    at = Math.max(0, Math.min(last, i));
    cursor.setAttribute("x1", x(at)); cursor.setAttribute("x2", x(at)); cursor.setAttribute("visibility", "visible");
    const ahead = range ? at - range.start : -1;
    const rows = ahead > 0
      ? [["Good", range.good[ahead], range.color], ["Middle", range.middle[ahead], "var(--quiet)"], ["Bad", range.bad[ahead], range.color]]
      : lines.map(l => [l.name, l.values[at], l.color]);
    const when = make("div", { className: "when" }, (ahead > 0 ? "About " : "") + niceDate(dates[at]));
    $("tip").replaceChildren(when, ...rows.map(([name, value, color]) => {
      const key = make("span", { className: "key" });
      key.style.background = color;
      return make("div", {}, key, make("b", {}, exact(value)), name);
    }));
    $("tip").hidden = false;
    const size = $("tip").getBoundingClientRect();
    $("tip").style.left = `${Math.min(innerWidth - size.width - 8, Math.max(8, left + 14))}px`;
    $("tip").style.top = `${Math.max(8, top - size.height - 10)}px`;
  };
  const hide = () => { $("tip").hidden = true; cursor.setAttribute("visibility", "hidden"); };
  picture.addEventListener("pointermove", event => {
    const place = (event.clientX - picture.getBoundingClientRect().left - edge.left) / (width - edge.left - edge.right);
    show(Math.round(place * last), event.clientX, event.clientY);
  });
  picture.addEventListener("pointerleave", hide);
  picture.addEventListener("blur", hide);
  picture.addEventListener("keydown", event => {
    const move = { ArrowLeft: -1, ArrowRight: 1, Home: -last, End: last }[event.key];
    if (!move) return;
    event.preventDefault();
    const place = picture.getBoundingClientRect();
    show(at + move, place.left + x(Math.max(0, Math.min(last, at + move))), place.top + 60);
  });

  const legend = make("div", { className: "legend" }, ...lines.map(l => {
    const key = make("span", { className: "key" });
    key.style.background = l.color;
    return make("span", {}, key, l.name);
  }));
  if (range) {
    const key = make("span", { className: "key band" });
    key.style.background = range.color;
    legend.append(make("span", {}, key, "Where 8 in 10 similar trades should end"));
  }
  box.replaceChildren(legend, picture);
  redraw[box.id] = () => drawChart(box, chart);
}

function niceStep(span) {
  const rough = span / 4 || 1, power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].find(n => n * power >= rough) * power;
}

/** The next `count` weekdays after a date. Market holidays are not known, so these are approximate. */
function weekdaysAfter(iso, count) {
  const day = new Date(`${iso}T12:00Z`), days = [];
  while (days.length < count) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() % 6) days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

/** Today's date in India, as 2026-12-16. */
const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * share = {symbol, name, now, history: [[date, price]], holds: {days: {chance, bad, middle, good, targets, sure}}}
 * now = {price, open, high} while the market is open, or null
 */
function showResult(share, hold, amount) {
  const { chance, bad, middle, good } = share.holds[hold];
  const [priceDate, price] = share.history.at(-1);
  const { now } = share;
  $("share-line").replaceChildren(
    now ? `${share.name}, ${rupeesExact(now.price)} at ${niceTime(setup.updated)} on ${niceDate(setup.updated.slice(0, 10))}, ${signedPercent(now.price / price - 1)} since the last close. `
        : `${share.name}, ${rupeesExact(price)} at the close on ${niceDate(priceDate)}. `,
    make("a", { href: `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(share.symbol)}`, target: "_blank", rel: "noopener" }, "Live price on NSE"));
  $("chance").textContent = percent(chance);
  $("verdict").textContent =
    (chance < 0.45 ? "A loss is more likely than a profit." : chance > 0.55 ? "A profit is more likely than a loss." : "That is close to a coin flip.")
    + ` This is for buying ${rupees.format(amount)} ${now ? "at today's opening price" : "when the market next opens"} and selling ${setup.holds[hold]} later, with about ${rupees.format(amount * setup.cost)} in costs.`;

  const part = (name, size, color) => {
    const block = make("span", {}, size > 0.2 ? `${name} ${percent(size)}` : percent(size));
    block.style.flex = `${size} 0 0`;
    block.style.background = color;
    return block;
  };
  const profit = Math.round(chance * 100) / 100;            // so that the two parts add up to 100%
  $("split").replaceChildren(part("Profit", profit, "var(--good)"), part("Loss", 1 - profit, "var(--bad)"));
  $("split").setAttribute("role", "img");
  $("split").setAttribute("aria-label", `Profit ${percent(profit)}, loss ${percent(1 - profit)}`);

  const past = setup.report.holds[hold].by_chance.find(group => group.low <= chance && chance < group.high);
  $("similar").textContent = past && past.trades >= ENOUGH_TRADES
    ? `In the test years, ${percent(past.happened)} of the ${whole.format(past.trades)} trades with a score like this one made a profit.`
    : "Too few trades in the test years had a score like this one to judge it.";

  $("outcomes").replaceChildren(
    tile("If it goes badly", signedRupees(amount * bad), `${signedPercent(bad)}. 1 in 10 trades should do worse.`),
    tile("Middle result", signedRupees(amount * middle), `${signedPercent(middle)}. Half do better, half worse.`),
    tile("If it goes well", signedRupees(amount * good), `${signedPercent(good)}. 1 in 10 trades should do better.`));

  // The range widens with the square root of time, the usual pattern for share prices.
  const spread = result => Array.from({ length: hold + 1 }, (_, day) => price * (1 + (result + setup.cost) * Math.sqrt(day / hold)));
  const dates = share.history.map(row => row[0]);
  const format = value => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: value < 100 ? 2 : 0 })}`;
  drawChart($("price-chart"), {
    label: `Price of ${share.name} over six months and its likely range when you sell`,
    dates: [...dates, ...weekdaysAfter(priceDate, hold)], format,
    lines: [{ name: "Price", color: "var(--blue)", values: [...share.history.map(row => row[1]), ...Array(hold).fill(null)] }],
    range: { color: "var(--blue)", start: dates.length - 1, bad: spread(bad), middle: spread(middle), good: spread(good) },
  });
  $("price-chart").append(tableView(["Date", "Closing price"], [...share.history].reverse().map(([date, close]) => [niceDate(date), format(close)])));
  showTargets(share.holds[hold], hold, amount);
}

function showTargets({ targets, sure }, hold, amount) {
  const period = setup.holds[hold];
  const usual = 0.95 * sure.target + 0.05 * sure.missed;
  $("sure").textContent = sure.target > 0
    ? `A 95% chance is possible only if you sell at a tiny gain of ${rupees.format(amount * sure.target)} (${percent(sure.target, 2)}). But the 1 trade in 20 that misses it would lose about ${rupees.format(amount * -sure.missed)}, so the average trade ${usual < 0 ? "still loses" : "makes only"} ${rupees.format(amount * Math.abs(usual))}.`
    : `No target has a 95% chance here. Within ${period}, even a tiny gain is missed more than 1 time in 20 once costs are paid.`;
  $("targets").replaceChildren(...table(["Sell when you are up", "Chance of getting there", "If missed, on average", "Average trade"],
    targets.map(({ target, chance, missed }) => [
      `${percent(target)} (${rupees.format(amount * target)})`, percent(chance),
      signedRupees(amount * missed), signedRupees(amount * (chance * target + (1 - chance) * missed))])));
  const test = setup.report.holds[hold].targets.by_chance.find(group => group.low <= targets[0].chance && targets[0].chance < group.high);
  $("targets-note").textContent = "All amounts are after costs. A high chance is not the same as a profit: small gains are common, but the misses cost more."
    + (test ? ` In the test years, targets given a chance of ${percent(test.low)} to ${percent(test.high)} were reached ${percent(test.happened)} of the time.` : "");
}

/** list = {after, shares: [{symbol, name, price, now, jumped, dropped, ended_higher}], record} */
function showList(list) {
  const [day] = weekdaysAfter(list.after, 1), jump = percent(setup.jump), test = setup.report.day;
  $("list-intro").textContent = `${day === todayInIndia() ? "For today" : "For the next market day"}, ${niceDate(day, { weekday: "long", day: "numeric", month: "long" })}. `
    + `These five have the best chance of going up ${jump} or more at some point in the day, counted from the opening price.`;
  const priceNow = ({ price, now }) => now
    ? `${rupeesExact(now.price)} now, ${signedPercent(now.price / now.open - 1)} since opening, best ${signedPercent(now.high / now.open - 1)}`
    : `${rupeesExact(price)} at the last close`;
  const [head, body] = table(["Share", `Up ${jump} or more`, `Down ${jump} or more`, "Ends the day higher"],
    list.shares.map(share => [
      make("div", {}, make("button", { type: "button", className: "link", onclick: () => checkShare(share.symbol) }, share.name),
        make("div", { className: "quiet" }, priceNow(share))),
      percent(share.jumped), percent(share.dropped), percent(share.ended_higher)]));
  $("list-table").replaceChildren(head, body);
  $("list-proof").textContent = `They are jumpy, not safe: they are also more likely than others to fall. `
    + `On ${whole.format(test.days)} test days, shares on this list went up ${jump} or more ${percent(test.list.jumped)} of the time (any share: ${percent(test.all.jumped)}). `
    + `They also fell ${jump} or more ${percent(test.list.dropped)} of the time, and ended the day higher only ${percent(test.list.ended_higher)} of the time.`;
  const record = list.record;
  $("list-record").textContent = record
    ? `Live results so far, after ${record.days} market ${record.days === 1 ? "day" : "days"}: ${record.listed_jumped} of ${record.listed} listed shares went up ${jump} or more. For any share it was ${percent(record.any_share)}.`
    + (record.days < 20 ? " That is too few days to judge." : "")
    : "Live results will appear here after the first full market day.";
  $("list").hidden = false;
}

function checkShare(symbol) {
  $("share").value = symbol;
  $("form").requestSubmit();
  scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

const niceTime = time => new Date(time).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

function marketIsOpen() {
  const india = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const minutes = india.getHours() * 60 + india.getMinutes();
  return india.getDay() % 6 !== 0 && minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30;
}

function showUpdated() {
  const hours = (Date.now() - new Date(setup.updated)) / 36e5;
  $("updated").textContent = `Updated ${niceDate(setup.updated.slice(0, 10), { day: "numeric", month: "long" })} at ${niceTime(setup.updated)} India time. `
    + (hours > 26 ? "These prices are old: the automatic update may have stopped."
      : hours > 3 && marketIsOpen() ? `These prices are ${Math.floor(hours)} hours old, because an update is late.`
      : "Prices refresh about every 30 minutes while the market is open, and every 12 hours otherwise.");
}

function showProof(hold) {
  const test = setup.report.holds[hold], models = setup.comparison[`profit_${hold}`];
  $("proof").hidden = false;                                // a hidden chart has no width to draw in
  const better = test.right_range[0] > test.usual_answer_right;
  $("proof-intro").textContent =
    `The model was tested on ${whole.format(test.trades)} trades held for ${setup.holds[hold]}, from ${niceDate(test.from)} to ${niceDate(test.to)}. It had never seen those years. `
    + (better ? "Its profit or loss calls were a little better than always giving the usual answer."
              : "Its profit or loss calls were not clearly better than always giving the usual answer, so treat the chance as a rough guide.")
    + (Math.abs(test.inside_range - 0.8) < 0.03 ? " The range of gains and losses was much more dependable." : "");
  $("scores").replaceChildren(
    tile("Right about profit or loss", percent(test.right, 1), `Always giving the usual answer was right ${percent(test.usual_answer_right, 1)} of the time.`),
    tile("Results inside the range", percent(test.inside_range, 1), "The aim is 80%."),
    tile("Average trade, any share", signedPercent(test.average_result, 2), `After costs. ${percent(test.made_profit)} of trades made a profit.`));

  $("honesty").replaceChildren(
    make("p", { className: "quiet" }, "Blue bar: trades that really made a profit. Upright line: the chance the model gave. The closer they are, the better."),
    ...test.by_chance.map(b => {
      const bar = make("i"), mark = make("u");
      bar.style.width = percent(b.happened, 1);
      mark.style.left = percent(b.said, 1);
      const name = b.low === 0 ? `Below ${percent(b.high)}` : b.high === 1 ? `${percent(b.low)} or more` : `${percent(b.low)} to ${percent(b.high)}`;
      const few = b.trades < ENOUGH_TRADES;
      return make("div", { className: few ? "row few" : "row" }, make("span", {}, name), make("div", { className: "track" }, bar, mark),
        make("span", {}, few ? "Too few " : `${percent(b.happened)} `, make("span", { className: "quiet count" }, `${few ? "trades: " : "of "}${whole.format(b.trades)}`)));
    }));

  const money = test.money;
  const lines = [
    { name: "The model's five favourite shares", color: "var(--blue)", values: money.model },
    { name: "All 80 shares equally", color: "var(--orange)", values: money.all },
    { name: "A NIFTY 50 fund, bought once", color: "var(--aqua)", values: money.fund }];
  drawChart($("money-chart"), { label: "Growth of one lakh rupees for three ways of investing", dates: money.dates, format: v => rupeesShort.format(v), exact: v => rupees.format(v), lines });
  const yearEnds = money.dates.map((date, i) => i).filter(i => i === money.dates.length - 1 || money.dates[i].slice(0, 4) !== money.dates[i + 1].slice(0, 4));
  const [from, to] = test.picks_vs_all_range;
  $("money-chart").append(
    tableView(["Up to", ...lines.map(l => l.name)], yearEnds.map(i => [niceDate(money.dates[i]), ...lines.map(l => rupees.format(l.values[i]))])),
    make("p", { className: "quiet" }, `Per trade, the model's favourites earned ${percent(Math.abs(test.picks_vs_all), 2)} ${test.picks_vs_all < 0 ? "less" : "more"} than the average share. `
      + (from < 0 && to > 0 ? `That could easily be luck: the likely range is ${signedPercent(from, 2)} to ${signedPercent(to, 2)}.` : `The likely range is ${signedPercent(from, 2)} to ${signedPercent(to, 2)}.`)));

  const names = { usual: "No model, the usual answer", simple: "Simple model, used here", "simple, free": "Simple model, less careful", trees: "Boosted trees", deep: "Deep learning (GRU)" };
  $("models").replaceChildren(...table(["Model", "Right", "AUC (0.5 is guessing)", "Error"],
    Object.entries(names).map(([key, name]) => [name, percent(models[key].right, 1), models[key].auc.toFixed(3), models[key].log_loss.toFixed(4)])));
}

function fail(text) {
  $("message").textContent = text;
  $("message").hidden = false;
}

async function load(address) {
  const reply = await fetch(address);
  if (!reply.ok) throw new Error(`${address}: ${reply.status}`);
  return reply.json();
}

const loadShare = async symbol => ({ symbol, ...await load(`api/share/${encodeURIComponent(symbol)}.json`) });

/** While the page stays open, look for new prices every 5 minutes. */
async function lookForNewPrices() {
  if (!setup) return;
  try {
    const fresh = await load("api/setup.json");
    if (fresh.updated !== setup.updated) {
      const [list, share] = await Promise.all([load("api/list.json"), shown && loadShare(shown.symbol)]);
      setup = fresh;
      showList(list);
      if (share) showResult(share, shown.hold, shown.amount);
    }
  } catch (error) {
    console.error(error);                                   // keep the older prices on screen
  }
  showUpdated();
}
setInterval(lookForNewPrices, 5 * 60 * 1000);

const chosenHold = () => Number(document.querySelector("input[name=hold]:checked").value);

$("form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("form").querySelector("button");
  $("message").hidden = true;
  button.disabled = true;
  $("result").classList.add("waiting");
  try {
    const asked = $("share").value;
    const share = await loadShare(asked);
    if (asked !== $("share").value) return;                 // another share was picked while this one was loading
    $("result").hidden = false;
    shown = { symbol: asked, hold: chosenHold(), amount: Number($("amount").value) };
    showResult(share, shown.hold, shown.amount);
  } catch (error) {
    console.error(error);
    $("result").hidden = true;
    shown = null;
    fail("Could not get the prices for this share. Please try again in a minute.");
  } finally {
    button.disabled = false;
    $("result").classList.remove("waiting");
  }
});

$("holds").addEventListener("change", () => {
  showProof(chosenHold());
  if (!$("result").hidden) $("form").requestSubmit();       // keep both parts of the page on the same holding time
});

let waiting;
addEventListener("resize", () => {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(() => Object.entries(redraw).forEach(([id, draw]) => {
    const extras = [...$(id).children].slice(2);            // keep the table and notes under the chart
    if ($(id).clientWidth) { draw(); $(id).append(...extras); }
  }));
});

load("api/setup.json").then(answer => {
  setup = answer;
  $("share").append(...setup.shares.map(s => make("option", { value: s.symbol, selected: s.symbol === "RELIANCE" }, s.name)));
  $("holds").append(...Object.entries(setup.holds).map(([days, name]) =>
    make("label", {}, make("input", { type: "radio", name: "hold", value: days, checked: days === "10" }), name)));
  $("trained").textContent = `The model has learnt from prices up to ${niceDate(setup.trained_up_to)}.`;
  showUpdated();
  showProof(chosenHold());
  load("api/list.json").then(showList).catch(error => console.error(error));   // the rest of the page works without the list
}).catch(error => {
  console.error(error);
  fail("The page could not load its data. Please refresh to try again.");
});
