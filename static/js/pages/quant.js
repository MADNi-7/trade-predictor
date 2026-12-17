// The quantitative system: a score for every busy Indian share, a portfolio of pretend money, and how the system did in tests.
import { lines } from "../charts.js";
import { change, count, day, direction, longDay, money, ofHundred, percent, rupees, shortName, shortRupees, time } from "../format.js";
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

/** The signals that did the most for this share's score, for and against. */
export function reasons(row, weights) {
  const parts = names.map((name, i) => ({ name, part: weights[name] * (row[FIRST + i] - 0.5), high: row[FIRST + i] >= 0.5 })).sort((a, b) => b.part - a.part);
  const say = ({ name, high }) => SIGNALS[name][high ? 2 : 3];
  return { good: parts.filter(one => one.part > 0).slice(0, 2).map(say), bad: parts.filter(one => one.part < 0).slice(-2).reverse().map(say) };
}

/** One line for a share's own page, or null if the share has no score. */
export async function scoreFact(symbol) {
  const quant = await readQuant().catch(() => null), row = quant?.newest.shares.find(one => one[0] === symbol);
  if (!row) return null;
  const { good, bad } = reasons(row, quant.weights);
  return ["Quant score, best is 100", make("span", make("a", { href: "#/quant" }, String(row[1])), make("small", ` ${(row[1] >= 50 ? good : bad).join(", ")}`))];
}

/** A score from 1 to 100 as a bar. */
export const scoreBar = score => {
  const fill = make("i");
  fill.style.width = `${score}%`;
  return make("span.chance-bar.score-bar", fill, make("b", String(score)));
};

function scores(quant, find, signal) {
  const body = make("div"), { shares } = quant.newest;
  let shown = ROWS;
  const draw = side => {
    save("quantSide", side);
    const order = side === "weak" ? [...shares].reverse() : shares, rows = order.slice(0, shown).map(row => ({ row, company: find(row[0]) })).filter(one => one.company);
    body.replaceChildren(table(["Share", "Price", "Score", "Why"], rows.map(({ row, company }) => {
      const why = reasons(row, quant.weights);
      return [make("a", { href: companyLink(company) }, shortName(company.name), make("small", company.symbol.slice(0, -3))),
        make("div", live(company.symbol, "money", money(company.price, company.currency)), make("br"), live(company.symbol, "day", change(company.day), direction(company.day))),
        scoreBar(row[1]), make("small", (side === "weak" ? why.bad : why.good).join(", "))];
    }), "quant"), shown < shares.length && make("p", make("button.plain", { type: "button", onclick: () => { shown += ROWS; draw(side); } }, `Show ${ROWS} more`)));
    follow(rows.map(one => one.company), signal);
  };
  draw(saved("quantSide", "strong"));
  return [choice("Show", { strong: "Strongest", weak: "Weakest" }, saved("quantSide", "strong"), side => { shown = ROWS; draw(side); }), body];
}

function portfolio(quant, find) {
  const { portfolio: book, rules } = quant, worth = book.history.at(-1)?.[1] ?? book.start_money, held = Object.entries(book.held);
  const company = symbol => find(symbol), link = symbol => (company(symbol) ? make("a", { href: companyLink(company(symbol)) }, shortName(company(symbol).name)) : symbol.slice(0, -3));
  const parts = [make("p", `It began on ${longDay(book.started)} ${book.started.slice(0, 4)} with ${rupees(book.start_money)} of pretend money. Once a week it moves to the strongest shares, at the next opening price, and pays realistic costs.`)];
  if (book.history.length > 1) {
    const first = book.history[0];
    parts.push(make("p.big", rupees(worth), make("small", make("b", { className: direction(worth - book.start_money) }, ` ${change(worth / book.start_money - 1)}`), ` since the start. NIFTY 500: ${change(book.history.at(-1)[2] / first[2] - 1)}`)),
      lines({ dates: book.history.map(row => row[0]), axis: shortRupees, label: "Value of the pretend portfolio", height: 240,
        series: [{ name: "Portfolio", color: "var(--ink)", values: book.history.map(row => row[1]) }, { name: "NIFTY 500", color: "var(--line-3)", values: book.history.map(row => row[2] / first[2] * book.start_money) }] }));
  }
  if (book.orders) parts.push(make("p", book.orders.wanted.length
    ? `It is about to hold these ${book.orders.wanted.length} shares. The list was saved on ${longDay(book.orders.saved)} at ${time(book.orders.saved)}, so it trades at the first opening price after that, which nobody knew then:`
    : "The NIFTY 500 is below its 200-day average, so its rules say: hold cash and wait."),
  make("p.names", book.orders.wanted.flatMap((symbol, i) => [i ? ", " : "", link(symbol)])));
  if (held.length) parts.push(make("details", make("summary", `The ${held.length} shares it holds now`), table(["Share", "Since", "Worth", "Result"], held.sort((a, b) => b[1].value - a[1].value).map(([symbol, share]) =>
    [link(symbol), day(share.since), rupees(share.value), make(`b.${direction(share.value - share.paid)}`, change(share.value / share.paid - 1))]))));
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

function exam(quant) {
  const { report } = quant, { results, link, checks, years } = report, all = report.lines;
  const named = { portfolio: ["This system", "var(--ink)"], nifty500: ["NIFTY 500", "var(--line-3)"], nifty50: ["NIFTY 50", "var(--line-2)"] };
  const grow = name => results[name], to = day(report.to, { month: "long", year: "numeric" });
  return section("The exam: 2021 to 2026, years it had never seen",
    make("p", `Tested on every share that traded on NSE, ${count(report.companies)} companies, also those that failed later, such as DHFL and Jet Airways. To decide in any year it learnt only from results known before that year.`),
    table(["After costs", "Growth per year", "Worst fall", "Usual swing in a year"], Object.entries(named).map(([name, [text]]) => [text, change(grow(name).per_year), percent(grow(name).worst_fall, 1), percent(grow(name).swing)])),
    lines({ dates: all.dates, axis: shortRupees, label: "Growth of one lakh rupees", series: Object.entries(named).map(([name, [text, color]]) => ({ name: text, color, values: all[name].map(value => value * 100000) })) }),
    make("p.note", "₹1,00,000 at the start. Without dividends and tax for all three."),
    make("div.columns.two",
      section("What it is good at",
        steps(link.steps),
        make("p", `Shares are put in ten groups by score. The bars show the next month compared with the average share. It is best at finding shares to avoid: the weakest tenth did ${percent(Math.abs(link.steps[0]), 1)} worse in a month. The strongest tenth beat the middle share ${percent(link.top_beat)} of the time, the weakest only ${percent(link.bottom_beat)}.`)),
      section("What it cannot do",
        make("ul.plain-list",
          make("li", `It does not beat the market clearly. It grew ${change(grow("portfolio").per_year)} a year against ${change(grow("nifty500").per_year)} for the NIFTY 500, and that gap is small enough to be luck. What it did better was fall less.`),
          make("li", `Random portfolios with the same rules did worse only ${percent(report.beat_random)} of the time.`),
          make("li", `Small shares boomed in these years: holding all ${count(report.rules.from)} in equal parts grew ${change(grow("everyone").per_year)} a year before costs, but with a worst fall of ${percent(grow("everyone").worst_fall)}.`),
          make("li", `With double costs it would have grown ${change(checks.double_cost)} a year. If every share that left the exchange had become worthless, ${change(checks.total_loss_when_gone)}.`)))),
    make("details", make("summary", "Year by year"), table(["Year", ...Object.values(named).map(([text]) => text)], Object.keys(years.portfolio).map(year => [year, ...Object.keys(named).map(name => make(`b.${direction(years[name][year])}`, change(years[name][year])))]))));
}

/** The same rules on US shares. It failed there, and that belongs on this page too. */
function abroad({ us, report }) {
  const { results, practice, link, india, companies, years } = us, rows = { portfolio: "This system in the US", sp500: "S&P 500", everyone: "All 1,000 shares in equal parts, no costs" };
  return section("We also tried the US. It did not work there",
    make("p", `The same rules, without any change, on the 1,000 US shares that trade the most. ${count(companies)} companies were among them at some time.`),
    table(["2021 to 2026, after costs", "Growth per year", "Worst fall"], Object.entries(rows).map(([name, text]) => [text, change(results[name].per_year), percent(results[name].worst_fall, 1)])),
    make("p", `It fell less than the market but grew only half as much. On the practice years 2010 to 2020 the order was close to guessing: the strongest tenth beat the middle share ${percent(practice.top_beat)} of the time. In the exam it was ${percent(link.top_beat)}, against ${percent(report.link.top_beat)} in India. So Bhaav gives no scores for US shares.`),
    make("p", "A likely reason is that far more money and computers look for the same patterns in the US, so little is left to find."),
    make("details", make("summary", "Year by year"), table(["Year", "This system", "S&P 500"], Object.keys(years.portfolio).map(year => [year, ...["portfolio", "sp500"].map(name => make(`b.${direction(years[name][year])}`, change(years[name][year])))]))),
    make("p.note", `Free US data leaves out companies that failed or were bought, which can flatter a test. In India, where they are known, leaving them out changed the system’s growth only from ${change(india.all.per_year)} to ${change(india.only_living.per_year)} a year.`));
}

function method(quant) {
  const { weights, report, rules } = quant, widest = Math.max(...Object.values(weights).map(Math.abs)), models = report.models_exam;
  return section("How it works",
    make("p", "Firms such as Hudson River Trading work like this: measure many small signals, join them into one score, follow fixed rules, and test everything on years the system has not seen. They hold a trade for minutes, with very fast computers. This one looks once a day and keeps shares for weeks, so it needs neither."),
    make("div.causes.steps", names.map(name => ({ name, weight: weights[name] })).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).map(({ name, weight }) => {
      const bar = make(`i.${weight < 0 ? "loss" : "gain"}`);
      bar.style.width = `${Math.abs(weight) / widest * 50}%`;
      return make("div", make("span", make("b", SIGNALS[name][0]), SIGNALS[name][1] && make("small", SIGNALS[name][1])), make("div.cause-bar", bar), make("span", weight > 0 ? "good" : "bad"));
    })),
    make("p.note", "Longer bars count more. These sizes were learnt from the past, not chosen by hand. Signals that say nearly the same thing share their weight, so one of a pair can look odd alone."),
    make("ol.plain-list", make("li", `Every market day after the close, score the ${count(1000)} shares that trade the most.`), make("li", `Once a week, hold the ${rules.shares} strongest in equal parts.`),
      make("li", `Keep a share until it falls out of the top ${rules.keep}, because every change costs 0.2% to 0.6%.`), make("li", "Hold cash while the NIFTY 500 is below its average of 200 days.")),
    make("p", `These rules were chosen from ${report.tried} sets, using 2010 to 2020 only, and were fixed before the exam. In practice fancier models did about equally well, so the simple one was chosen. In the exam they found a little more: the link between score and result was ${models.linear.link.toFixed(3)} for this simple one, ${models["boosted trees"].link.toFixed(3)} for boosted trees and ${models["neural network"].link.toFixed(3)} for a neural network. Zero would be pure guessing, and 1 would be perfect.`));
}

export default async function quantPage(_, signal) {
  const quant = await readQuant();
  if (!quant) return ["Quant", make("h1", "The first scores are being made"), make("p", "Please look again after the next market day.")];
  const { companies } = await readWorld(), bySymbol = new Map(companies.map(company => [company.symbol, company])), find = symbol => bySymbol.get(symbol), { newest } = quant;
  return ["Quant",
    make("div.lead", make("p.dateline", `Scores after the close on ${longDay(newest.day)}, saved at ${time(newest.saved)}`), make("h1", `${count(newest.shares.length)} shares, ranked by numbers alone`),
      make("p", "Think of a class: 100 is the first in class and 1 is the last, judged by eleven signs in past prices. ", make("b", "A score of 100 does not mean 100% sure. "),
        `In our test, the top tenth of shares did better than the middle share ${ofHundred(quant.report.link.top_beat)} times, and the bottom tenth ${ofHundred(quant.report.link.bottom_beat)} times.`)),
    scores(quant, find, signal), portfolio(quant, find), exam(quant), quant.us && abroad(quant), method(quant),
    make("p.note", "For learning, not for advice. No one can know exactly what a share will do, and this system does not claim to.")].flat().filter(Boolean);
}
