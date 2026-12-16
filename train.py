"""Tests the model on years it has never seen, then trains the final version for the app.

Run:  python train.py practice      (2015 to 2020, used for choosing settings)
      python train.py exam          (2021 to 2026, the results shown in the app; also saves the model)

Meant to run on Google Colab: see train_on_colab.ipynb.

How the test works: to predict 2021 the model learns only from trades that had
finished before 2021 began. To predict 2022 it learns from trades finished before
2022, and so on.
"""
import json
import sys

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

import data
from features import (DAY_QUESTIONS, HOLDS, PICKS, TARGETS, TRADE_COST, make_day_outcomes, make_features,
                      make_market_features, make_outcomes)
from model import chance, limit_extremes, predict_trade, reach_target

PRACTICE_YEARS = range(2015, 2021)
EXAM_YEARS = range(2021, 2027)
MODEL_DIR = data.ROOT / "models"
RANGE = {"bad": 0.1, "middle": 0.5, "good": 0.9}
HEIGHTS = np.r_[np.arange(0.05, 1, 0.05), np.arange(1, 6, 0.25), np.arange(6, 16)]      # in daily swings

# How freely logistic regression may trust what it finds. Chosen on the practice years:
# profit, loss and direction are mostly noise, while the size of a move can be predicted.
CAREFUL, FREE = 1e-4, 1e-2
DAY_TRUST = {"jumped": FREE, "dropped": FREE, "ended_higher": CAREFUL}


def build_table(prices):
    """One row per share per day: the features, and what happened next."""
    market = make_market_features(prices[data.NIFTY], prices[data.VIX])
    parts = []
    for symbol in data.SHARES["symbol"]:
        part = make_features(prices[symbol], market)
        columns = list(part.columns)
        for hold in HOLDS:
            part = part.join(make_outcomes(prices[symbol], hold).add_suffix(f"_{hold}"))
        part = part.join(make_day_outcomes(prices[symbol]))
        part["sell_date_1"] = pd.Series(part.index, index=part.index).shift(-1)
        parts.append(part.assign(symbol=symbol))
    table = pd.concat(parts).reset_index()
    return table.dropna(subset=columns).reset_index(drop=True), columns


def split(table, days, year):
    """Learn from what was finished before the year began; test on what started in it."""
    start, end = pd.Timestamp(year, 1, 1), pd.Timestamp(year + 1, 1, 1)
    finished = table[f"sell_date_{days}"]
    return table[finished < start], table[(table["date"] >= start) & (table["date"] < end) & finished.notna()]


def fit_chance(rows, columns, answer, trust):
    """Logistic regression, returned as plain numbers that model.chance can use."""
    x = rows[columns].to_numpy()
    scaler = StandardScaler().fit(x)
    model = LogisticRegression(C=trust, max_iter=1000).fit(limit_extremes(scaler.transform(x)), rows[answer])
    return {"features": columns, "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(),
            "weights": model.coef_[0].tolist(), "offset": float(model.intercept_[0])}


def fit_trade(rows, columns, hold):
    """Everything the app needs for one holding time."""
    swing = rows["swing_60d"]
    result, best = rows[f"result_{hold}"], rows[f"best_{hold}"] / swing
    before_costs = (result + TRADE_COST) / swing
    # A height so low that nobody missed it has no average, so it borrows the next one up.
    missed = pd.Series([before_costs[best < height].mean() for height in HEIGHTS]).bfill()
    return {**fit_chance(rows, columns, f"profit_{hold}", CAREFUL),
            "range": {name: float((result / swing).quantile(q)) for name, q in RANGE.items()},
            # For each height: how often the price got there, and the average end when it did not.
            "targets": {"height": HEIGHTS.tolist(),
                        "reached": [float((best >= height).mean()) for height in HEIGHTS],
                        "missed": missed.tolist()}}


def fit_day(rows, columns):
    """Will a share jump 2%, drop 2%, or end higher on the next market day?"""
    return {question: fit_chance(rows, columns, question, DAY_TRUST[question]) for question in DAY_QUESTIONS}


def trade_exam(table, columns, hold, years):
    parts = []
    for year in years:
        train, test = split(table, hold, year)
        numbers = fit_trade(train, columns, hold)
        out = test[["date", "symbol", "swing_60d"]].join(predict_trade(numbers, test))
        out["result"], out["best"] = test[f"result_{hold}"], test[f"best_{hold}"]
        out["usual_answer"] = train[f"profit_{hold}"].mean() > 0.5          # what most past trades did
        for target in TARGETS:
            out[f"reach_{target}"] = reach_target(numbers, test["swing_60d"], target)[0]
        parts.append(out)
    return pd.concat(parts, ignore_index=True)


def day_exam(table, columns, years):
    parts = []
    for year in years:
        train, test = split(table, 1, year)
        numbers = fit_day(train, columns)
        out = test[["date", "symbol", *DAY_QUESTIONS]].copy()
        for question in DAY_QUESTIONS:
            out[f"{question}_chance"] = chance(numbers[question], test)
        parts.append(out)
    return pd.concat(parts, ignore_index=True)


def likely_range(values_by_month, rounds=2000):
    """95% range for an average, resampling whole months because trades in a month move together."""
    sums, counts = values_by_month.sum().to_numpy(), values_by_month.count().to_numpy()
    picks = np.random.default_rng(0).integers(0, len(sums), (rounds, len(sums)))
    return np.quantile(sums[picks].sum(1) / counts[picks].sum(1), [0.025, 0.975]).tolist()


def top_picks(rows, column):
    return rows[rows.groupby("date")[column].rank(ascending=False, method="first") <= PICKS]


def money_test(exam, hold):
    """Grow 1,00,000 rupees. One part of the money is invested each day and held for `hold` days."""
    best = top_picks(exam, "chance")
    lines = {}
    for name, trades in {"model": best, "all": exam}.items():
        daily = trades.groupby("date")["result"].mean()
        parts = pd.DataFrame({k: (1 + daily.iloc[k::hold]).cumprod() for k in range(hold)})
        # Each amount is known only once its trades have been sold, `hold` days later.
        lines[name] = 100_000 * parts.reindex(daily.index).ffill().fillna(1).mean(axis=1).shift(hold).fillna(1)
    return pd.DataFrame(lines), best.groupby("date")["result"].mean() - exam.groupby("date")["result"].mean()


def target_test(exam):
    """Did prices reach each target as often as the model said, and did selling there pay?"""
    by_target, said, happened = [], [], []
    for target in TARGETS:
        reached = exam["best"] >= target + TRADE_COST
        by_target.append({"target": target, "said": exam[f"reach_{target}"].mean(), "happened": reached.mean(),
                          "missed": exam["result"][~reached].mean(),
                          "average": exam["result"].where(~reached, target).mean()})
        said.append(exam[f"reach_{target}"])
        happened.append(reached)
    pairs = pd.DataFrame({"said": pd.concat(said), "happened": pd.concat(happened).astype(float)})
    groups = pairs.groupby(pd.cut(pairs["said"], np.linspace(0, 1, 11), right=False), observed=True)
    by_chance = groups.agg(said=("said", "mean"), happened=("happened", "mean"), trades=("said", "size"))
    return {"by_target": by_target,
            "by_chance": [{"low": b.left, "high": b.right, **row} for b, row in by_chance.to_dict("index").items()]}


def trade_report(exam, hold, fund):
    profit = exam["result"] > 0
    month = exam["date"].dt.to_period("M")
    right = ((exam["chance"] > 0.5) == profit).astype(float)
    inside = exam["result"].between(exam["bad"], exam["good"])
    jumpiness = pd.qcut(exam["swing_60d"], 3, labels=["calm", "normal", "jumpy"])

    buckets = pd.cut(exam["chance"], [0, 0.40, 0.45, 0.50, 0.55, 0.60, 1], right=False)
    by_chance = exam.assign(profit=profit).groupby(buckets, observed=True).agg(
        trades=("result", "size"), said=("chance", "mean"), happened=("profit", "mean"), average=("result", "mean"))

    lines, extra = money_test(exam, hold)
    fund = fund.reindex(lines.index, method="ffill")
    lines["fund"] = 100_000 * fund / fund.iloc[0]
    weekly = lines.iloc[::5]
    if weekly.index[-1] != lines.index[-1]:
        weekly = pd.concat([weekly, lines.iloc[[-1]]])

    return {
        "trades": len(exam), "from": str(exam["date"].min().date()), "to": str(exam["date"].max().date()),
        "made_profit": profit.mean(), "average_result": exam["result"].mean(),
        "right": right.mean(), "right_range": likely_range(right.groupby(month)),
        "right_by_year": right.groupby(exam["date"].dt.year).mean().to_dict(),
        "usual_answer_right": (exam["usual_answer"] == profit).mean(),
        "auc": roc_auc_score(profit, exam["chance"]),
        "by_chance": [{"low": b.left, "high": b.right, **row} for b, row in by_chance.to_dict("index").items()],
        "inside_range": inside.mean(), "below_range": (exam["result"] < exam["bad"]).mean(),
        "inside_range_by_jumpiness": inside.groupby(jumpiness, observed=True).mean().to_dict(),
        "targets": target_test(exam),
        "picks_vs_all": extra.mean(), "picks_vs_all_range": likely_range(extra.groupby(extra.index.to_period("M"))),
        "money": {"dates": [str(d.date()) for d in weekly.index],
                  **{name: weekly[name].round().astype(int).tolist() for name in weekly}},
    }


def day_report(exam):
    """How the daily list of likely jumpers did, next to all shares."""
    listed = top_picks(exam, "jumped_chance")
    return {"days": exam["date"].nunique(), "from": str(exam["date"].min().date()), "to": str(exam["date"].max().date()),
            "all": {q: exam[q].mean() for q in DAY_QUESTIONS},
            "list": {q: listed[q].mean() for q in DAY_QUESTIONS},
            "list_said": {q: listed[f"{q}_chance"].mean() for q in DAY_QUESTIONS},
            "auc": {q: roc_auc_score(exam[q], exam[f"{q}_chance"]) for q in DAY_QUESTIONS}}


if __name__ == "__main__":
    stage = sys.argv[1]
    years = {"practice": PRACTICE_YEARS, "exam": EXAM_YEARS}[stage]
    prices = data.load()
    table, columns = build_table(prices)

    report = {"holds": {}}
    for hold, label in HOLDS.items():
        r = report["holds"][hold] = trade_report(trade_exam(table, columns, hold, years), hold, prices[data.FUND]["close"])
        print(f"\n{label}: right {r['right']:.1%} (likely {r['right_range'][0]:.1%} to {r['right_range'][1]:.1%}), "
              f"usual answer {r['usual_answer_right']:.1%}, inside 80% range {r['inside_range']:.1%}")
        for t in r["targets"]["by_target"]:
            print(f"  target +{t['target']:.0%}: said {t['said']:.1%}, happened {t['happened']:.1%}, "
                  f"if missed {t['missed']:+.1%}, average {t['average']:+.2%}")
    d = report["day"] = day_report(day_exam(table, columns, years))
    print(f"\nDaily list, {d['days']} days")
    for question in DAY_QUESTIONS:
        print(f"  {question:12s} list {d['list'][question]:.1%} (said {d['list_said'][question]:.1%}), "
              f"all shares {d['all'][question]:.1%}, AUC {d['auc'][question]:.3f}")

    if stage == "exam":
        final = {"trained_up_to": str(table["date"].max().date()),
                 "holds": {hold: fit_trade(table[table[f"sell_date_{hold}"].notna()], columns, hold) for hold in HOLDS},
                 "day": fit_day(table[table["sell_date_1"].notna()], columns)}
        MODEL_DIR.mkdir(exist_ok=True)
        (MODEL_DIR / "model.json").write_text(json.dumps(final, indent=1), encoding="utf-8")
        (MODEL_DIR / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
