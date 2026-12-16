// How good the forecasts really are, tested on years the model had never seen.
import { lines } from "../charts.js";
import { change, count, day, direction, percent, rupees, shortRupees } from "../format.js";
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

function trades(hold) {
  const { report, comparison, holds, trained_up_to } = store.setup, test = report.holds[hold], { money } = test;
  const [from, to] = test.picks_vs_all_range, better = test.right_range[0] > test.usual_answer_right;
  const series = [
    { name: "Model’s five picks", color: "var(--ink)", values: money.model },
    { name: "All 80 shares", color: "var(--line-2)", values: money.all },
    { name: "NIFTY 50 fund, bought once", color: "var(--line-3)", values: money.fund }];
  const yearEnds = money.dates.map((_, i) => i).filter(i => i === money.dates.length - 1 || money.dates[i].slice(0, 4) !== money.dates[i + 1].slice(0, 4));

  return [
    table(["", "Model", "To compare"], [
      ["Right about profit or loss", percent(test.right, 1), `${percent(test.usual_answer_right, 1)} by always giving the usual answer`],
      ["Results inside the predicted range", percent(test.inside_range, 1), "80% was the aim"],
      ["Average trade, any share", make(`b.${direction(test.average_result)}`, change(test.average_result, 2)), `after costs, and ${percent(test.made_profit)} made a profit`]], "score"),
    make("p", `${better ? "Its profit or loss calls were a little better than the usual answer." : "Its profit or loss calls were not clearly better than the usual answer, so treat that chance as a rough guide."} The range is the dependable part. Tested on ${count(test.trades)} trades from ${day(test.from)} to ${day(test.to)}.`),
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
  return ["Record",
    make("div.lead", make("h1", "Nobody can promise a profit. Here is the proof."),
      make("p", "Bhaav was tested on years it had never seen. To predict 2021 it learnt only from trades that had finished before 2021, and so on up to today.")),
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
      table(["Forecast for", "Right", "Always saying “up”", "Inside the range"], Object.entries(holds).map(([hold, label]) =>
        [label, percent(gold_report[hold].right, 1), percent(gold_report[hold].went_up, 1), percent(gold_report[hold].inside_range, 1)])),
      make("p", "Gold rose so often in these years that always saying “up” did just as well as the forecast. The range was right on target."))];
}
