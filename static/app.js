"use strict";

const $ = id => document.getElementById(id);
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const rupeesShort = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-IN");
const percent = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`.replace("-", "−");
const signedPercent = (x, digits = 1) => (x > 0 ? "+" : "") + percent(x, digits);
const signedRupees = x => (x < 0 ? "−" : "+") + rupees.format(Math.abs(x));
const niceDate = (iso, parts = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${iso}T00:00`).toLocaleDateString("en-IN", parts);

let setup;               // shares, holding times, costs and test results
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

/** share = {name, history: [[date, price]], holds: {days: {chance, bad, middle, good}}} */
function showResult(share, hold, amount) {
  const { chance, bad, middle, good } = share.holds[hold];
  const [priceDate, price] = share.history.at(-1);
  $("share-line").textContent = `${share.name}, ₹${price.toLocaleString("en-IN", { maximumFractionDigits: 2 })} at the close on ${niceDate(priceDate)}`;
  $("chance").textContent = percent(chance);
  $("verdict").textContent =
    (chance < 0.45 ? "A loss is more likely than a profit." : chance > 0.55 ? "A profit is more likely than a loss." : "That is close to a coin flip.")
    + ` This is for buying ${rupees.format(amount)} when the market next opens and selling ${setup.holds[hold]} later, with about ${rupees.format(amount * setup.cost)} in costs.`;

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

  const past = setup.report[hold].by_chance.find(group => group.low <= chance && chance < group.high);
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
}

function showProof(hold) {
  const test = setup.report[hold], models = setup.comparison[hold];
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

  const names = { usual: "No model, the usual answer", simple: "Simple model, used here", trees: "Boosted trees", deep: "Deep learning (GRU)" };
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

const chosenHold = () => Number(document.querySelector("input[name=hold]:checked").value);

$("form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("form").querySelector("button");
  $("message").hidden = true;
  button.disabled = true;
  $("result").classList.add("waiting");
  try {
    const asked = $("share").value;
    const share = await load(`api/share/${encodeURIComponent(asked)}.json`);
    if (asked !== $("share").value) return;                 // another share was picked while this one was loading
    $("result").hidden = false;
    showResult(share, chosenHold(), Number($("amount").value));
  } catch (error) {
    console.error(error);
    $("result").hidden = true;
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
  showProof(chosenHold());
}).catch(error => {
  console.error(error);
  fail("The page could not load its data. Please refresh to try again.");
});
