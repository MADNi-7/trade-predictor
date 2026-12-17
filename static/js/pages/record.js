// How often Bhaav is right: first in two pictures, then the full test on years it had never seen.
import { chanceBar, dots, lines } from "../charts.js";
import { change, count, day, direction, ofHundred, percent, rupees, shortRupees } from "../format.js";
import { choice, make, section, table } from "../dom.js";
import { save, saved, store } from "../store.js";
import { jumpList } from "./today.js";

const MODELS = { usual: "No model, the usual answer", simple: "Simple model, used here", "simple, free": "Simple model, less careful", trees: "Boosted trees", deep: "Deep learning (GRU)" };
const FEW = 500;

/** A bar for what happened, with an upright line where the model said it would be. */
function saidAndHappened(groups) {
  return make("div.honest", groups.map(group => {
    const bar = make("i"), mark = make("u");
    bar.style.width = percent(group.happened, 1);
    mark.style.left = percent(group.said, 1);
    const name = group.low === 0 ? `Below ${percent(group.high)}` : group.high === 1 ? `${percent(group.low)} or more` : `${percent(group.low)} to ${percent(group.high)}`;
    const few = group.trades < FEW;
    return make(few ? "div.few" : "div", make("span", name), make("div", bar, mark), make("span", few ? "too few" : percent(group.happened)), make("small", `${count(group.trades)} trades`));
  }));
}

const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;

/** What can be forecast and what cannot, as a hundred dots each. */
function twoAnswers() {
  const tests = Object.values(store.setup.report.holds), sure = store.setup.sure.at(-1);
  const card = (value, name, ...text) => make("div", dots(value), make("div", make("h2", name), make("p.answer", ofHundred(value)), text.map(line => make("p", line))));
  return make("div.two-answers",
    card(average(tests.map(test => test.ranges[sure].inside)), "Where the price will be",
      `Bhaav gives a lowest and a highest price. This is how often the real price ended between them. The aim was ${sure}.`),
    card(average(tests.map(test => test.right)), "Profit or loss in a few weeks",
      "That is like tossing a coin. Even bigger AI models were hardly better. Be careful with anyone who promises more."));
}

/** How often simply keeping ended in a profit. */
function waiting() {
  const { market, single } = store.setup.longer, years = (new Date(market.to) - new Date(market.from)) / 864e5 / 365.25;
  return section("What gave a profit 95 times out of 100? Waiting.",
    make("p", `The SENSEX is 30 big Indian companies together. If you had bought it on any day since ${market.from.slice(0, 4)} and waited, you would have made a profit this many times out of 100:`),
    table(["If you waited", "The SENSEX", "One single share"], Object.entries(market.keep).map(([time, { profit }]) => [time, chanceBar(profit), chanceBar(single.keep[time].profit)]), "waiting"),
    make("p", make("b", "One share alone stays a gamble. "), `After 5 years, ${ofHundred(single.keep["5 years"].lost_half)} had lost half their value or more.`),
    make("p", make("b", "This is history, not a promise. "), `${Math.floor(years)} years is not long: it is only about ${Math.round(years / 5)} separate stretches of 5 years. In Japan, shares bought at the top in 1989 needed 34 years to come back. And a profit can still be less than a bank deposit pays.`),
    make("p.note", `Costs of ${percent(store.setup.cost, 2)} are taken off. Dividends, fund fees and tax are not counted. Single shares: the ${single.busiest} that traded the most on NSE at the time, bought once a month since ${single.from.slice(0, 4)}, also those that failed later. Counted up to ${day(market.to)}.`));
}

function trades(hold) {
  const { report, comparison, holds, trained_up_to } = store.setup, test = report.holds[hold], { money } = test, widest = Object.values(test.ranges).at(-1);
  const [from, to] = test.picks_vs_all_range, better = test.right_range[0] > test.usual_answer_right;
  const series = [
    { name: "Model’s five picks", color: "var(--ink)", values: money.model },
    { name: "All 80 shares", color: "var(--line-2)", values: money.all },
    { name: "NIFTY 50 fund, bought once", color: "var(--line-3)", values: money.fund }];
  const yearEnds = money.dates.map((_, i) => i).filter(i => i === money.dates.length - 1 || money.dates[i].slice(0, 4) !== money.dates[i + 1].slice(0, 4));

  return [
    table(["", "Model", "To compare"], [
      ["Right about profit or loss", percent(test.right, 1), `${percent(test.usual_answer_right, 1)} by always giving the usual answer`],
      ...Object.entries(test.ranges).map(([sure, range]) => [`Ended inside the range for ${sure} of 100`, percent(range.inside, 1), `the range is usually ${change(range.usual_bad, 0)} to ${change(range.usual_good, 0)}`]),
      ["Average trade, any share", make(`b.${direction(test.average_result)}`, change(test.average_result, 2)), `after costs, and ${percent(test.made_profit)} made a profit`]], "score"),
    make("p", `${better ? "Its profit or loss calls were a little better than the usual answer." : "Its profit or loss calls were not clearly better than the usual answer, so treat that chance as a rough guide."} The range is the dependable part. Tested on ${count(test.trades)} trades from ${day(test.from)} to ${day(test.to)}.`),
    make("p", `The widest range held ${percent(widest.calm)} of the time for calm shares and ${percent(widest.jumpy)} for jumpy ones. When the whole market falls at once it holds less: of the trades begun in ${day(`${widest.worst_month}-15`, { month: "long", year: "numeric" })}, only ${percent(widest.inside_worst_month)} stayed inside.`),
    make("div.columns.two",
      section("When it gave a chance of profit", saidAndHappened(test.by_chance), make("p.note", "The bar is how often there really was a profit. The upright line is what the model said.")),
      section("When it gave a chance of reaching a target", saidAndHappened(test.targets.by_chance), make("p.note", "Here the bar and the line almost meet. These chances can be trusted."))),
    section("What ₹1,00,000 would have become, after costs",
      lines({ dates: money.dates, series, axis: shortRupees, label: "Growth of one lakh rupees in three ways" }),
      make("p", `Per trade, the model’s picks earned ${percent(Math.abs(test.picks_vs_all), 2)} ${test.picks_vs_all < 0 ? "less" : "more"} than the average share. ${from < 0 && to > 0 ? "That could easily be luck" : "That is more than luck would usually give"}: the likely range is ${change(from, 2)} to ${change(to, 2)}.`),
      make("details", make("summary", "Show the numbers"), table(["Up to", ...series.map(line => line.name)], yearEnds.map(i => [day(money.dates[i]), ...series.map(line => rupees(line.values[i]))])))),
    section("Would a fancier model do better?",
      table(["Model", "Right", "AUC", "Error"], Object.entries(MODELS).map(([key, name]) => { const score = comparison[`profit_${hold}`][key]; return [name, percent(score.right, 1), score.auc.toFixed(3), score.log_loss.toFixed(4)]; })),
      make("p.note", `All of them were tested on the same ${holds[hold]} trades. AUC is 0.5 for guessing and 1 for perfect. A lower error is better. The model has learnt from prices up to ${day(trained_up_to)}.`)),
  ];
}

export default function record() {
  const { report, gold_report, holds, jump } = store.setup, test = report.day, live = store.market.list.record;
  const body = make("div"), draw = hold => { save("recordHold", Number(hold)); body.replaceChildren(...trades(hold)); };
  draw(saved("recordHold", 10));
  const sure = Object.keys(gold_report[20].ranges);
  return ["Record",
    make("div.lead", make("h1", "How often is Bhaav right?"),
      make("p", "We tested it on 2021 to 2026, years it had never seen. Each picture shows 100 forecasts, and the filled dots came true.")),
    twoAnswers(), waiting(),
    make("details.full-test", make("summary", "Show the full test with all the numbers"),
      make("p", "To predict 2021, Bhaav learnt only from trades that had finished before 2021, and so on up to today."),
      choice("Trades kept for", holds, saved("recordHold", 10), draw), body,
      make("div.columns.two",
        section("The daily list of jumpy shares",
          table(["On the next day", "On the list", "Any share"], [
            [`Rose ${percent(jump)} or more`, percent(test.list.jumped), percent(test.all.jumped)],
            [`Fell ${percent(jump)} or more`, percent(test.list.dropped), percent(test.all.dropped)],
            ["Ended higher than it opened", percent(test.list.ended_higher), percent(test.all.ended_higher)]]),
          make("p", "The list is twice as good as guessing at finding shares that move. They fall as easily as they rise."),
          make("p.note", live ? `Live since training: ${live.listed_jumped} of ${live.listed} listed shares rose ${percent(jump)} or more in ${live.days} market ${live.days === 1 ? "day" : "days"}. For any share it was ${percent(live.any_share)}.${live.days < 20 ? " That is too few days to judge." : ""}` : "Live results will appear after the first full market day.")),
        jumpList()),
      section("Gold",
        table(["Forecast for", "Up or down right", "Always saying “up”", ...sure.map(one => `Inside the ${one} range`)], Object.entries(holds).map(([hold, label]) =>
          [label, percent(gold_report[hold].right, 1), percent(gold_report[hold].went_up, 1), ...sure.map(one => percent(gold_report[hold].ranges[one].inside, 1))])),
        make("p", "Gold rose so often in these years that always saying “up” did just as well as the forecast. The ranges held nearly as often as they should.")))];
}
