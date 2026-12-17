"""Finds the weight of each signal, and tests the whole system on years it has never seen. Runs on Google Colab.

    python train_quant.py practice     compares models and rules on 2010 to 2020, and picks one of each
    python train_quant.py exam         tests that one choice on 2021 to 2026, then trains the version the website uses
    python train_quant.py us           takes the same rules to the United States: only the signal weights are chosen again

For every year, the models learn only from results that were already known before that year began.
"""
import json
import sys
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd

from quant import SIGNALS, WEEK, choose, trade_cost

ROOT = Path(__file__).parent
CHOICE = ROOT / "models" / "quant_choice.json"
PRACTICE, EXAM = range(2010, 2021), range(2021, 2027)
WEEKS = 52
LINES = {"in": ["nifty50", "nifty500"], "us": ["sp500"]}          # what to compare with; the last one stands for the whole market
NAMES = list(SIGNALS)


def load(market="in"):
    end = "" if market == "in" else f"_{market}"
    table = pd.read_parquet(ROOT / "data" / f"quant{end}.parquet")
    table[NAMES] = (table[NAMES] / 250).astype("float32")
    index = pd.read_parquet(ROOT / "data" / f"quant{end}_index.parquet").set_index("date")
    index["market"] = index[LINES[market][-1]]
    scored = table[table["listed"] & table["month"].notna()].copy()
    # The question: which shares do better than the others over the next month? Places, so that no single jump decides.
    scored["goal"] = scored.groupby("date")["month"].rank(pct=True).astype("float32") - 0.5
    return table, scored, index


# ---------- Models: each learns from past rows and gives one number for each new row ----------
def same_weights(past, new):
    """Every signal counts the same. Only its direction, up or down, is learnt."""
    way = np.sign(past[NAMES].T.to_numpy() @ past["goal"].to_numpy())
    return new[NAMES].to_numpy() @ way


def ridge(past, strength=2000.0):
    x, y = past[NAMES].to_numpy(dtype=float), past["goal"].to_numpy(dtype=float)
    return np.linalg.solve(x.T @ x + strength * np.eye(len(NAMES)), x.T @ y)


def linear(past, new):
    return new[NAMES].to_numpy() @ ridge(past)


def trees(past, new):
    from sklearn.ensemble import HistGradientBoostingRegressor
    model = HistGradientBoostingRegressor(max_iter=250, learning_rate=0.03, max_leaf_nodes=15, min_samples_leaf=2000, l2_regularization=50, random_state=0)
    return model.fit(past[NAMES], past["goal"]).predict(new[NAMES])


def network(past, new):
    import torch
    from torch import nn
    torch.manual_seed(0)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    x, y = (torch.tensor(past[columns].to_numpy(dtype="float32"), device=device) for columns in (NAMES, "goal"))
    total = 0
    for _ in range(3):                                       # three networks, averaged
        net = nn.Sequential(nn.Linear(len(NAMES), 32), nn.ReLU(), nn.Dropout(0.1), nn.Linear(32, 16), nn.ReLU(), nn.Linear(16, 1)).to(device)
        best = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=1e-2)
        for _ in range(6):
            for batch in torch.randperm(len(x), device=device).split(8192):
                best.zero_grad()
                ((net(x[batch])[:, 0] - y[batch]) ** 2).mean().backward()
                best.step()
        net.eval()
        with torch.no_grad():
            total = total + net(torch.tensor(new[NAMES].to_numpy(dtype="float32"), device=device))[:, 0].cpu().numpy()
    return total


MODELS = {"same weights": same_weights, "linear": linear, "boosted trees": trees, "neural network": network}


def walk_forward(scored, years, model):
    """Scores for each of these years from a model that stopped learning before the year began."""
    parts = []
    for year in years:
        new = scored[scored["date"].dt.year == year]
        ready = scored["date"] < pd.Timestamp(year, 1, 1) - pd.Timedelta(days=45)       # so that every result was known
        if len(new) and ready.any():
            parts.append(pd.Series(MODELS[model](scored[ready], new), index=new.index))
    return pd.concat(parts)


# ---------- How good is the order? ----------
def judge(scored, scores):
    """Compares the order of the scores with what happened in the next month."""
    rows = scored.loc[scores.index, ["date", "month", "goal"]].assign(place=scores.groupby(scored.loc[scores.index, "date"]).rank(pct=True))
    by_week = rows.groupby("date")
    link = by_week.apply(lambda week: week["place"].corr(week["goal"]), include_groups=False)
    average = by_week["month"].transform("mean")
    tenth = np.ceil(rows["place"] * 10).clip(1, 10).astype(int)
    steps = (rows["month"] - average).groupby([rows["date"], tenth]).mean().groupby(level=1).mean()
    top, bottom = tenth == 10, tenth == 1
    beat = rows["month"] > by_week["month"].transform("median")
    months = link.iloc[::4]                                  # one week in four, because each result covers a month
    return {"link": link.mean(), "weeks_right": (link > 0).mean(), "sure": months.mean() / months.std() * np.sqrt(len(months)),
            "top_beat": beat[top].mean(), "bottom_beat": beat[bottom].mean(), "steps": steps.tolist(), "rows": len(rows)}


# ---------- The portfolio ----------
def by_week(table, dates):
    """The weeks to walk through: for each one, what every share did in the days after."""
    rows = table.loc[table["date"].isin(dates), ["date", "share", "week", "free", "busy_place"]].assign(row=lambda rows: rows.index)
    return {date: week.set_index("share") for date, week in rows.groupby("date")}


def run_portfolio(results, scores, index, rules, cost=1.0, ended=0.0, market="in"):
    """Follows the rules week by week with one unit of money. Returns the value after each week, and how much was traded.

    A share that did not trade, or was stuck at its daily limit, can be neither bought nor sold that day.
    cost=2 doubles the usual costs, and cost=0 leaves them out.
    """
    calm = index["market"] > index["market"].rolling(200).mean()
    weights, value, values, traded, held_for = {}, 1.0, {}, 0.0, []
    for number, (date, week) in enumerate(results.items()):
        # A share that has left the exchange was sold at its last price. `ended` tries a worse ending.
        lost = [share for share in weights if share not in week.index]
        for share in lost:
            value *= 1 + ended * weights[share]
            weights.pop(share)
        if number % rules["every"] == 0:
            marks = pd.Series(scores.reindex(week["row"]).to_numpy(), index=week.index)[week["busy_place"].between(1, rules["from"])].dropna()
            stuck = [share for share in weights if not week["free"][share]]
            wanted = []
            if not rules["market_rule"] or calm.loc[date]:
                wanted = choose(marks, [share for share in weights if share not in stuck], rules, set(week.index[week["free"]]))
            target = {share: 1 / rules["shares"] for share in [*stuck, *(share for share in wanted if share not in stuck)][: max(rules["shares"], len(stuck))]}
            # Shares that stay keep their size unless it has drifted far, because small corrections only cost money
            target = {share: (weights[share] if share in weights and (share in stuck or abs(size - weights[share]) < 0.5 / rules["shares"]) else size) for share, size in target.items()}
            total = sum(target.values())
            if total > 1:
                target = {share: size / total for share, size in target.items()}
            moved = {share: abs(target.get(share, 0) - weights.get(share, 0)) for share in {*target, *weights}}
            value *= 1 - cost * sum(size * trade_cost(week["busy_place"].get(share, 0), market) for share, size in moved.items())
            traded += sum(moved.values()) / 2
            weights = target
        gains = {share: float(week["week"].get(share, 0.0)) for share in weights}
        growth = 1 + sum(size * gains[share] for share, size in weights.items())
        weights = {share: size * (1 + gains[share]) / growth for share, size in weights.items()}
        value *= growth
        values[date] = value
        held_for.append(len(weights))
    return pd.Series(values), traded, float(np.mean(held_for))


def summary(values):
    """Growth per year, the worst fall, and growth compared with how bumpy it was."""
    moves = values.pct_change().fillna(values.iloc[0] - 1)
    years = len(values) / WEEKS * (WEEKS * WEEK / 252)
    peak = values.cummax().clip(lower=1)
    return {"per_year": values.iloc[-1] ** (1 / years) - 1, "worst_fall": (values / peak - 1).min(), "swing": moves.std() * np.sqrt(252 / WEEK),
            "steadiness": moves.mean() / moves.std() * np.sqrt(252 / WEEK), "total": values.iloc[-1] - 1}


def index_values(index, dates, name):
    """An index over the same weeks."""
    close = index[name]
    place = close.index.get_indexer(dates)
    later = np.minimum(place + WEEK, len(close) - 1)
    return pd.Series(np.cumprod(close.to_numpy()[later] / close.to_numpy()[place]), index=dates)


def everyone(table, dates, places):
    """All shares of the same group in equal parts, without costs: what blind choosing would give."""
    rows = table[table["date"].isin(dates) & table["listed"] & (table["busy_place"] <= places)]
    return (1 + rows.groupby("date")["week"].mean()).cumprod()


RULES = [dict(shares=shares, keep=shares * wide, every=every, market_rule=market, **{"from": places})
         for shares, wide, every, market, places in product((20, 40), (2, 4), (1, 4), (False, True), (300, 500, 1000))]


def practice():
    table, scored, index = load()
    print(f"{len(scored):,} rows, {scored['share'].nunique():,} companies, {scored['date'].min().date()} to {scored['date'].max().date()}")
    marks, scores = {}, {}
    for name in MODELS:
        scores[name] = walk_forward(scored, PRACTICE, name)
        marks[name] = judge(scored, scores[name])
        print(f"{name:15s} link {marks[name]['link']:.4f}  right weeks {marks[name]['weeks_right']:.1%}  sure {marks[name]['sure']:.1f}  top tenth beat the middle {marks[name]['top_beat']:.1%}, bottom tenth {marks[name]['bottom_beat']:.1%}")
    # A simpler model wins unless another is clearly better, because simple ones are easier to check and to trust
    best = "linear"
    for name in MODELS:
        if marks[name]["link"] > marks[best]["link"] * 1.15:
            best = name
    tried, weeks = [], by_week(table, scored.loc[scores[best].index, "date"].unique())
    for rules in RULES:
        values, traded, _ = run_portfolio(weeks, scores[best], index, rules)
        tried.append({"rules": rules, **summary(values), "traded": traded / (len(values) * WEEK / 252)})
    tried.sort(key=lambda one: -one["steadiness"])
    for one in tried[:8] + tried[-2:]:
        print({**one["rules"]}, {name: round(value, 3) for name, value in one.items() if name != "rules"})
    # The choice with the best neighbours, not the luckiest one: the average of all rule sets that share each setting
    setting = {name: pd.DataFrame([{**one["rules"], "steadiness": one["steadiness"], "wide": one["rules"]["keep"] // one["rules"]["shares"]} for one in tried]).groupby(name)["steadiness"].mean().idxmax()
               for name in ("shares", "wide", "every", "market_rule", "from")}
    rules = {"shares": int(setting["shares"]), "keep": int(setting["shares"] * setting["wide"]), "every": int(setting["every"]), "market_rule": bool(setting["market_rule"]), "from": int(setting["from"])}
    print("\nchosen model:", best, "| chosen rules:", rules)
    chosen = next(one for one in tried if one["rules"] == rules)
    CHOICE.write_text(json.dumps({"model": best, "rules": rules, "models": marks, "practice": {name: value for name, value in chosen.items() if name != "rules"}, "tried": len(tried)}, indent=1, default=float), encoding="utf-8")


def score_all(table, scored, years, make_scores):
    """Walk-forward scores, also for the last weeks, whose month is not over: their weeks still count for the portfolio."""
    parts = []
    for year in years:
        new = table[table["listed"] & (table["date"].dt.year == year)]
        if len(new):
            parts.append(pd.Series(make_scores(year, new), index=new.index))
    return pd.concat(parts)


def before(scored, year):
    """Rows whose results were known when the year began."""
    return scored[scored["date"] < pd.Timestamp(year, 1, 1) - pd.Timedelta(days=45)]


def take_exam(table, index, scores, rules, market):
    """Everything there is to say about one set of scores and rules."""
    table = table[table["week"].notna()]
    scores = scores[scores.index.isin(table.index)]
    weeks = by_week(table, table.loc[scores.index, "date"].unique())
    values, traded, held = run_portfolio(weeks, scores, index, rules, market=market)
    dates = values.index
    lines = {"portfolio": values, **{name: index_values(index, dates, name) for name in LINES[market]}, "everyone": everyone(table, dates, rules["from"])}
    years = {}
    for name, line in lines.items():
        ends = line.groupby(line.index.year).last()
        years[name] = (ends / ends.shift(1).fillna(1.0) - 1).round(4).to_dict()
    # What if things go worse than planned?
    again = lambda scores, **change: summary(run_portfolio(weeks, scores, index, rules, market=market, **change)[0])["per_year"]
    checks = {"double_cost": again(scores, cost=2.0), "total_loss_when_gone": again(scores, ended=-1.0), "no_cost": again(scores, cost=0.0)}
    rng = np.random.default_rng(0)                           # the same rules with random scores, 200 times
    luck = [again(pd.Series(rng.normal(size=len(scores)), index=scores.index), cost=0.0) for _ in range(200)]
    whole = lines[LINES[market][-1]]
    extra = values.pct_change().fillna(values.iloc[0] - 1) - whole.pct_change().fillna(whole.iloc[0] - 1)
    return {"from": str(dates[0].date()), "to": str(dates[-1].date()), "rules": rules, "results": {name: summary(line) for name, line in lines.items()}, "years": years, "checks": checks,
            "traded": traded / (len(values) * WEEK / 252), "held": held, "beat_random": float(np.mean(np.array(luck) < checks["no_cost"])), "random_middle": float(np.median(luck)),
            "weeks_beat": float((extra > 0).mean()), "sure": float(extra.mean() / extra.std() * np.sqrt(len(extra))),
            "lines": {"dates": [str(day.date()) for day in dates], **{name: line.round(4).tolist() for name, line in lines.items()}}}


def save(name, final):
    (ROOT / "models" / name).write_text(json.dumps(final, indent=1, default=float), encoding="utf-8")
    print(json.dumps({name: value for name, value in final["report"].items() if name not in ("lines", "models", "models_exam")}, indent=1, default=float))


def exam():
    table, scored, index = load()
    choice = json.loads(CHOICE.read_text(encoding="utf-8"))
    rules, model = choice["rules"], choice["model"]
    scores = score_all(table, scored, EXAM, lambda year, new: MODELS[model](before(scored, year), new))
    marks = {name: judge(scored, scores[scores.index.isin(scored.index)] if name == model else walk_forward(scored, EXAM, name)) for name in MODELS}      # the others only to compare
    report = {"model": model, "link": marks[model], **take_exam(table, index, scores, rules, "in"), "models": choice["models"], "models_exam": marks,
              "practice": choice["practice"], "tried": choice["tried"], "companies": int(scored["share"].nunique())}
    by_year = {year: dict(zip(NAMES, ridge(before(scored, year)).round(4).tolist())) for year in EXAM}
    save("quant.json", {"trained_up_to": str(scored["date"].max().date()), "weights": dict(zip(NAMES, ridge(scored).tolist())), "rules": rules, "weights_by_year": by_year, "report": report})


def without_the_dead(table):
    """The same table as Yahoo would give it: no share that has left the exchange since."""
    last = table.groupby("share")["date"].transform("max")
    return table[last > table["date"].max() - pd.Timedelta(days=45)]


def united_states():
    """Takes the rules chosen in India to another market. Only the source of the weights is chosen, on 2010 to 2020."""
    india_table, india_scored, india_index = load("in")
    table, scored, index = load("us")
    print(f"{len(scored):,} rows, {scored['share'].nunique():,} companies, {scored['date'].min().date()} to {scored['date'].max().date()}")
    rules = json.loads((ROOT / "models" / "quant.json").read_text(encoding="utf-8"))["rules"]
    past = {"Indian weights": lambda year: before(india_scored, year), "American weights": lambda year: before(scored, year),
            "weights from both": lambda year: pd.concat([before(india_scored, year), before(scored, year)])}
    scores_from = lambda name, years: score_all(table, scored, years, lambda year, new: new[NAMES].to_numpy() @ ridge(past[name](year)))
    known = lambda scores: scores[scores.index.isin(scored.index)]
    practice_marks = {name: judge(scored, known(scores_from(name, PRACTICE))) for name in past}
    best = "Indian weights"                                  # stays, unless another is clearly better
    for name, marks in practice_marks.items():
        print(f"practice  {name:18s} link {marks['link']:.4f}  sure {marks['sure']:.1f}  top tenth {marks['top_beat']:.1%}, bottom tenth {marks['bottom_beat']:.1%}")
        if marks["link"] > practice_marks[best]["link"] * 1.15:
            best = name
    print("chosen on the practice years:", best)

    exam_scores = {name: scores_from(name, EXAM) for name in past}
    marks = {name: judge(scored, known(scores)) for name, scores in exam_scores.items()}
    for name, mark in marks.items():
        print(f"exam      {name:18s} link {mark['link']:.4f}  sure {mark['sure']:.1f}  top tenth {mark['top_beat']:.1%}, bottom tenth {mark['bottom_beat']:.1%}")
    # How much does a test gain by forgetting the dead? Measured in India, where they are known
    india = {}
    for name, rows in {"all": india_table, "only_living": without_the_dead(india_table)}.items():
        scores = score_all(rows, india_scored, EXAM, lambda year, new: new[NAMES].to_numpy() @ ridge(before(india_scored, year)))
        rows = rows[rows["week"].notna()]
        scores = scores[scores.index.isin(rows.index)]
        values = run_portfolio(by_week(rows, rows.loc[scores.index, "date"].unique()), scores, india_index, rules)[0]
        india[name] = {**summary(values), "everyone": summary(everyone(rows, values.index, rules["from"]))["per_year"]}
    print("India, all against only the living:", {name: {key: round(value, 4) for key, value in one.items()} for name, one in india.items()})
    report = {"model": best, "link": marks[best], **take_exam(table, index, exam_scores[best], rules, "us"), "models": practice_marks, "models_exam": marks,
              "india": india, "companies": int(scored["share"].nunique())}
    from_rows = {"Indian weights": india_scored, "American weights": scored, "weights from both": pd.concat([india_scored, scored])}[best]
    save("quant_us.json", {"trained_up_to": str(scored["date"].max().date()), "weights": dict(zip(NAMES, ridge(from_rows).tolist())), "rules": rules, "report": report})


if __name__ == "__main__":
    {"practice": practice, "exam": exam, "us": united_states}[sys.argv[1]]()
