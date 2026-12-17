// The quantitative system: a score for every busy share in India and the US, portfolios of pretend money, and how it did in tests.
import { lines } from "../charts.js";
import { change, count, day, direction, longDay, money, percent, rupees, shortName, shortRupees, time } from "../format.js";
import { choice, live, make, section, table } from "../dom.js";
import { follow } from "../live.js";
import { readQuant, readWorld, save, saved } from "../store.js";
import { companyLink } from "./world.js";

// Each signal: its name, and how to say that a share is high or low on it compared with the other shares
const SIGNALS = {
  trend_year: ["Rise over the past year", "without the last month", "rose a lot in a year", "weak over the year"],
  trend_half: ["Rise over the past half year", "without the last month", "rose a lot in half a year", "weak over half a year"],
  last_month: ["Rise in the last month", "", "rose a lot last month", "rose less than others last month"],
  last_week: ["Rise in the last week", "", "rose a lot last week", "rose less than others last week"],
  near_high: ["Close to its highest price", "in a year", "near its highest price", "far below its highest price"],
  vs_average: ["Above its 200-day average", "", "above its usual price", "below its usual price"],
  steady: ["Rises steadily", "without big jumps", "a steady rise", "no steady rise"],
  swing: ["Jumps around", "from day to day", "jumpier than most", "calmer than most"],
  best_day: ["Had a big one-day jump", "in the last month", "a big jump last month", "no big jump last month"],
  busier: ["Trades more than usual", "", "busier than usual", "quieter than usual"],
  size: ["A lot of money trades in it", "every day", "among the busiest shares", "a quieter share"],
};
const names = Object.keys(SIGNALS), FIRST = 4;                       // a row is symbol, score, busy place, usual move, then the signals
const ROWS = 25;

const dollars = value => money(value, "USD");
const MARKETS = {
  in: { name: "India", file: "quant", where: "on NSE", cash: rupees, short: shortRupees, sample: 100000, index: "NIFTY 500", lines: { nifty500: ["NIFTY 500", "var(--line-3)"], nifty50: ["NIFTY 50", "var(--line-2)"] }, costs: "0.2% to 0.6%", nick: symbol => symbol.slice(0, -3),
    tested: companies => `Tested on every share that traded on NSE, ${count(companies)} companies, also those that failed later, such as DHFL and Jet Airways.` },
  us: { name: "United States", file: "quant_us", where: "on the big US exchanges", cash: dollars, short: value => (value >= 1000 ? `$${(value / 1000).toFixed(value % 1000 ? 1 : 0)}K` : `$${Math.round(value)}`), sample: 1000, index: "S&P 500", lines: { sp500: ["S&P 500", "var(--line-3)"] }, costs: "0.05% to 0.2%", nick: symbol => symbol,
    tested: companies => `The rules were taken from India without any change. Tested on ${count(companies)} US companies that are still listed today.` },
};

/** The signals that did the most for this share's score, for and against. */
export function reasons(row, weights) {
  const parts = names.map((name, i) => ({ name, part: weights[name] * (row[FIRST + i] - 0.5), high: row[FIRST + i] >= 0.5 })).sort((a, b) => b.part - a.part);
  const say = ({ name, high }) => SIGNALS[name][high ? 2 : 3];
  return { good: parts.filter(one => one.part > 0).slice(0, 2).map(say), bad: parts.filter(one => one.part < 0).slice(-2).reverse().map(say) };
}

/** One line for a share's own page, or null if the share has no score. */
export async function scoreFact(symbol) {
  const quant = /\.NS$/.test(symbol) || !symbol.includes(".") ? await readQuant(symbol.endsWith(".NS") ? "quant" : "quant_us").catch(() => null) : null, row = quant?.newest.shares.find(one => one[0] === symbol);
  if (!row) return null;
  const { good, bad } = reasons(row, quant.weights);
  return ["Quant score", make("span", make("a", { href: "#/quant" }, `${row[1]} of 100`), make("small", ` ${(row[1] >= 50 ? good : bad).join(", ")}`))];
}

/** A score from 1 to 100 as a bar. */
export const scoreBar = score => {
  const fill = make("i");
  fill.style.width = `${score}%`;
  return make("span.chance-bar.score-bar", fill, make("b", String(score)));
};

function scores(quant, market, find, signal) {
  const body = make("div"), { shares } = quant.newest;
  let shown = ROWS;
  const draw = side => {
    save("quantSide", side);
    const order = side === "weak" ? [...shares].reverse() : shares, rows = order.slice(0, shown).map(row => ({ row, company: find(row[0]) })).filter(one => one.company);
    body.replaceChildren(table(["Share", "Price", "Score", "Why"], rows.map(({ row, company }) => {
      const why = reasons(row, quant.weights);
      return [make("a", { href: companyLink(company) }, shortName(company.name), make("small", market.nick(company.symbol))),
        make("div", live(company.symbol, "money", money(company.price, company.currency)), make("br"), live(company.symbol, "day", change(company.day), direction(company.day))),
        scoreBar(row[1]), make("small", (side === "weak" ? why.bad : why.good).join(", "))];
    }), "quant"), shown < shares.length && make("p", make("button.plain", { type: "button", onclick: () => { shown += ROWS; draw(side); } }, `Show ${ROWS} more`)));
    follow(rows.map(one => one.company), signal);
  };
  draw(saved("quantSide", "strong"));
  return [choice("Show", { strong: "Strongest", weak: "Weakest" }, saved("quantSide", "strong"), side => { shown = ROWS; draw(side); }), body];
}

function portfolio(quant, market, find) {
  const { portfolio: book, rules } = quant, worth = book.history.at(-1)?.[1] ?? book.start_money, held = Object.entries(book.held);
  const company = symbol => find(symbol), link = symbol => (company(symbol) ? make("a", { href: companyLink(company(symbol)) }, shortName(company(symbol).name)) : market.nick(symbol));
  const parts = [make("p", `It began on ${longDay(book.started)} ${book.started.slice(0, 4)} with ${market.cash(book.start_money)} of pretend money. Once a week it moves to the strongest shares, at the next opening price, and pays realistic costs.`)];
  if (book.history.length > 1) {
    const first = book.history[0];
    parts.push(make("p.big", market.cash(worth), make("small", make("b", { className: direction(worth - book.start_money) }, ` ${change(worth / book.start_money - 1)}`), ` since the start. ${market.index}: ${change(book.history.at(-1)[2] / first[2] - 1)}`)),
      lines({ dates: book.history.map(row => row[0]), axis: market.short, value: market.cash, label: "Value of the pretend portfolio", height: 240,
        series: [{ name: "Portfolio", color: "var(--ink)", values: book.history.map(row => row[1]) }, { name: market.index, color: "var(--line-3)", values: book.history.map(row => row[2] / first[2] * book.start_money) }] }));
  }
  if (book.orders) parts.push(make("p", book.orders.wanted.length
    ? `It is about to hold these ${book.orders.wanted.length} shares. The list was saved on ${longDay(book.orders.saved)} at ${time(book.orders.saved)}, so it trades at the first opening price after that, which nobody knew then:`
    : `The ${market.index} is below its 200-day average, so its rules say: hold cash and wait.`),
  make("p.names", book.orders.wanted.flatMap((symbol, i) => [i ? ", " : "", link(symbol)])));
  if (held.length) parts.push(make("details", make("summary", `The ${held.length} shares it holds now`), table(["Share", "Since", "Worth", "Result"], held.sort((a, b) => b[1].value - a[1].value).map(([symbol, share]) =>
    [link(symbol), day(share.since), market.cash(share.value), make(`b.${direction(share.value - share.paid)}`, change(share.value / share.paid - 1))]))));
  if (book.sold) parts.push(make("p.note", `Sold so far: ${count(book.sold)}, of which ${count(book.won)} made a profit after costs.`));
  if (book.days < 60) parts.push(make("p.note", `${book.days ? `Only ${book.days} market ${book.days === 1 ? "day" : "days"} so far` : "It has only just begun"}. Luck decides such a short time. Judge it after a year or more.`));
  parts.push(make("p.note", "Every list is kept with its date on ", make("a", { href: "https://github.com/MADNi-7/trade-predictor/tree/record", rel: "noopener" }, "GitHub"), ", where anyone can check that nothing was changed later."));
  return section(`The portfolio: ${rules.shares} shares, pretend money`, parts);
}

/** Ten steps from the weakest tenth to the strongest: how each did against the average share in the next month. */
function steps(values) {
  const widest = Math.max(...values.map(Math.abs));
  return make("div.causes.steps", values.map((value, i) => {
    const bar = make(`i.${value < 0 ? "loss" : "gain"}`);
    bar.style.width = `${Math.abs(value) / widest * 50}%`;
    return make("div", make("span", i === 0 ? "Weakest tenth" : i === 9 ? "Strongest tenth" : `${i * 10 + 1} to ${i * 10 + 10}`), make("div.cause-bar", bar), make(`b.${direction(value)}`, change(value, 2)));
  }));
}

/** What the numbers say about the system against its market, in plain words. Luck is ruled out only beyond 2. */
function against(market, report) {
  const { portfolio: ours, ...others } = report.results, theirs = others[Object.keys(market.lines)[0]], much = `${change(ours.per_year)} a year against ${change(theirs.per_year)} for the ${market.index}`;
  const grew = Math.abs(report.sure) < 2 ? `It does not beat the market clearly. It grew ${much}, and that gap is small enough to be luck.` : ours.per_year > theirs.per_year ? `It grew ${much}. That is more than luck would usually give.` : `It did worse than the market: it grew ${much}.`;
  return `${grew} ${ours.worst_fall > theirs.worst_fall ? "What it did better was fall less." : "It also fell further at its worst."}`;
}

function exam(quant, market) {
  const { report } = quant, { results, link, checks, years, india } = report, all = report.lines, named = { portfolio: ["This system", "var(--ink)"], ...market.lines };
  return section("The exam: 2021 to 2026, years it had never seen",
    make("p", `${market.tested(report.companies)} To decide in any year it learnt only from results known before that year.`),
    india && make("p", make("b", "This test looks better than it should. "), `Free data forgets US companies that failed or were bought. In India, where they are known, forgetting them changes the system’s growth from ${change(india.all.per_year)} to ${change(india.only_living.per_year)} a year, and that of all shares in equal parts from ${change(india.all.everyone)} to ${change(india.only_living.everyone)}.`),
    table(["After costs", "Growth per year", "Worst fall", "Usual swing in a year"], Object.entries(named).map(([name, [text]]) => [text, change(results[name].per_year), percent(results[name].worst_fall, 1), percent(results[name].swing)])),
    lines({ dates: all.dates, axis: market.short, value: market.cash, label: "Growth of the same money in each", series: Object.entries(named).map(([name, [text, color]]) => ({ name: text, color, values: all[name].map(value => value * market.sample) })) }),
    make("p.note", `${market.cash(market.sample)} at the start. Without dividends and tax.`),
    make("div.columns.two",
      section("How the order did",
        steps(link.steps),
        make("p", `Shares are put in ten groups by score. The bars show the next month compared with the average share. The weakest tenth did ${percent(Math.abs(link.steps[0]), 1)} ${link.steps[0] < 0 ? "worse" : "better"} in a month. The strongest tenth beat the middle share ${percent(link.top_beat)} of the time, the weakest ${percent(link.bottom_beat)}.`)),
      section("What it cannot do",
        make("ul.plain-list",
          make("li", against(market, report)),
          make("li", `Random portfolios with the same rules did worse ${percent(report.beat_random)} of the time, before costs. Pure guessing would give 50%.`),
          make("li", `Holding all ${count(report.rules.from)} shares in equal parts grew ${change(results.everyone.per_year)} a year before costs, with a worst fall of ${percent(results.everyone.worst_fall)}.`),
          make("li", `With double costs it would have grown ${change(checks.double_cost)} a year.${india ? "" : ` If every share that left the exchange had become worthless, ${change(checks.total_loss_when_gone)}.`}`)))),
    make("details", make("summary", "Year by year"), table(["Year", ...Object.values(named).map(([text]) => text)], Object.keys(years.portfolio).map(year => [year, ...Object.keys(named).map(name => make(`b.${direction(years[name][year])}`, change(years[name][year])))]))));
}

function method(quant, market) {
  const { weights, report, rules } = quant, widest = Math.max(...Object.values(weights).map(Math.abs)), models = report.models_exam;
  const choosing = report.india
    ? `Only the source of the signal sizes was chosen here, on 2010 to 2020: “${report.model}”. In the exam the link between score and result was ${Object.entries(models).map(([name, mark]) => `${mark.link.toFixed(3)} for ${name}`).join(", ")}.`
    : `These rules were chosen from ${report.tried} sets, using 2010 to 2020 only, and were fixed before the exam. In practice fancier models did about equally well, so the simple one was chosen. In the exam they found a little more: the link between score and result was ${models.linear.link.toFixed(3)} for this simple one, ${models["boosted trees"].link.toFixed(3)} for boosted trees and ${models["neural network"].link.toFixed(3)} for a neural network.`;
  return section("How it works",
    make("p", "Firms such as Hudson River Trading work like this: measure many small signals, join them into one score, follow fixed rules, and test everything on years the system has not seen. They hold a trade for minutes, with very fast computers. This one looks once a day and keeps shares for weeks, so it needs neither."),
    make("div.causes.steps", names.map(name => ({ name, weight: weights[name] })).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).map(({ name, weight }) => {
      const bar = make(`i.${weight < 0 ? "loss" : "gain"}`);
      bar.style.width = `${Math.abs(weight) / widest * 50}%`;
      return make("div", make("span", make("b", SIGNALS[name][0]), SIGNALS[name][1] && make("small", SIGNALS[name][1])), make("div.cause-bar", bar), make("span", weight > 0 ? "good" : "bad"));
    })),
    make("p.note", "Longer bars count more. These sizes were learnt from the past, not chosen by hand. Signals that say nearly the same thing share their weight, so one of a pair can look odd alone."),
    make("ol.plain-list", make("li", `Every market day after the close, score the ${count(1000)} shares that trade the most.`), make("li", `Once a week, hold the ${rules.shares} strongest in equal parts.`),
      make("li", `Keep a share until it falls out of the top ${rules.keep}, because every change costs ${market.costs}.`), make("li", `Hold cash while the ${market.index} is below its average of 200 days.`)),
    make("p", `${choosing} Zero would be pure guessing, and 1 would be perfect.`));
}

export default async function quantPage(code, signal) {
  const chosen = MARKETS[code] ? code : "in", market = MARKETS[chosen], quant = await readQuant(market.file);
  const pick = choice("Market", Object.fromEntries(Object.entries(MARKETS).map(([key, one]) => [key, one.name])), chosen, value => { location.hash = value === "in" ? "#/quant" : `#/quant/${value}`; });
  if (!quant) return ["Quant", make("h1", "The first scores are being made"), pick, make("p", "Please look again after the next market day.")];
  const { companies } = await readWorld(), bySymbol = new Map(companies.map(company => [company.symbol, company])), find = symbol => bySymbol.get(symbol), { newest } = quant;
  return ["Quant",
    make("div.lead", make("p.dateline", `Scores after the close on ${longDay(newest.day)}, saved ${newest.saved.slice(0, 10) === newest.day ? "" : `on ${day(newest.saved.slice(0, 10), { day: "numeric", month: "short" })} `}at ${time(newest.saved)}`), make("h1", `${count(newest.shares.length)} shares, ranked by numbers alone`),
      make("p", `The shares that trade the most ${market.where}. A score of 100 is the strongest and 1 the weakest, from eleven signals in past prices. It is not a promise: in tests, a share from the strongest tenth did better than the middle share `,
        `${percent(quant.report.link.top_beat)} of the time, and one from the weakest tenth ${percent(quant.report.link.bottom_beat)}.`)),
    pick, scores(quant, market, find, signal), portfolio(quant, market, find), exam(quant, market), method(quant, market),
    make("p.note", "For learning, not for advice. No one can know exactly what a share will do, and this system does not claim to.")].flat();
}
