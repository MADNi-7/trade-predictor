"""Tests the model on years it has never seen, then trains the final version for the app.

Meant to run on Google Colab: see train_on_colab.ipynb.

How the test works: to predict 2021 the model learns only from trades that had
finished before 2021 began. To predict 2022 it learns from trades finished before
2022, and so on. The settings below were chosen using PRACTICE_YEARS only, so
EXAM_YEARS are a fair test.
"""
import json

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

import data
from features import HOLDS, make_features, make_market_features, make_outcomes
from model import limit_extremes, predict

PRACTICE_YEARS = range(2015, 2021)
EXAM_YEARS = range(2021, 2027)
MODEL_DIR = data.ROOT / "models"
PICKS = 5                      # the money test buys this many shares at a time
RANGE = {"bad": 0.1, "middle": 0.5, "good": 0.9}


def build_table(prices):
    """One row per share per day: the features, and how a trade started then turned out."""
    market = make_market_features(prices[data.NIFTY], prices[data.VIX])
    parts = []
    for symbol in data.SHARES["symbol"]:
        part = make_features(prices[symbol], market)
        columns = list(part.columns)
        for hold in HOLDS:
            part = part.join(make_outcomes(prices[symbol], hold).add_suffix(f"_{hold}"))
        parts.append(part.assign(symbol=symbol))
    table = pd.concat(parts).reset_index()
    return table.dropna(subset=columns).reset_index(drop=True), columns


def split(table, hold, year):
    """Learn from trades that finished before the year began; test on trades started in it."""
    start, end = pd.Timestamp(year, 1, 1), pd.Timestamp(year + 1, 1, 1)
    train = table[table[f"sell_date_{hold}"] < start]
    test = table[(table["date"] >= start) & (table["date"] < end) & table[f"result_{hold}"].notna()]
    return train, test


def fit(train, columns, hold):
    """Logistic regression, returned as plain numbers that model.predict can use."""
    x, result = train[columns].to_numpy(), train[f"result_{hold}"]
    scaler = StandardScaler().fit(x)
    # The small C keeps the model from sounding surer than it should.
    model = LogisticRegression(C=1e-4, max_iter=500).fit(limit_extremes(scaler.transform(x)), result > 0)
    in_swings = result / train["swing_60d"]
    return {"features": columns, "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(),
            "weights": model.coef_[0].tolist(), "offset": float(model.intercept_[0]),
            "range": {name: float(in_swings.quantile(q)) for name, q in RANGE.items()}}


def take_exam(table, columns, hold, years):
    parts = []
    for year in years:
        train, test = split(table, hold, year)
        out = test[["date", "symbol", "swing_60d"]].join(predict(fit(train, columns, hold), test))
        out["result"] = test[f"result_{hold}"]
        out["usual_answer"] = (train[f"result_{hold}"] > 0).mean() > 0.5    # what most past trades did
        parts.append(out)
    return pd.concat(parts, ignore_index=True)


def likely_range(values_by_month, rounds=2000):
    """95% range for an average, resampling whole months because trades in a month move together."""
    sums, counts = values_by_month.sum().to_numpy(), values_by_month.count().to_numpy()
    picks = np.random.default_rng(0).integers(0, len(sums), (rounds, len(sums)))
    return np.quantile(sums[picks].sum(1) / counts[picks].sum(1), [0.025, 0.975]).tolist()


def money_test(exam, hold):
    """Grow 1,00,000 rupees. One part of the money is invested each day and held for `hold` days."""
    best = exam[exam.groupby("date")["chance"].rank(ascending=False, method="first") <= PICKS]
    lines = {}
    for name, trades in {"model": best, "all": exam}.items():
        daily = trades.groupby("date")["result"].mean()
        parts = pd.DataFrame({k: (1 + daily.iloc[k::hold]).cumprod() for k in range(hold)})
        # Each amount is known only once its trades have been sold, `hold` days later.
        lines[name] = 100_000 * parts.reindex(daily.index).ffill().fillna(1).mean(axis=1).shift(hold).fillna(1)
    return pd.DataFrame(lines), best.groupby("date")["result"].mean() - exam.groupby("date")["result"].mean()


def summarise(exam, hold, fund):
    profit = exam["result"] > 0
    said_profit = exam["chance"] > 0.5
    month = exam["date"].dt.to_period("M")
    right = (said_profit == profit).astype(float)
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
        "picks_vs_all": extra.mean(), "picks_vs_all_range": likely_range(extra.groupby(extra.index.to_period("M"))),
        "money": {"dates": [str(d.date()) for d in weekly.index],
                  **{name: weekly[name].round().astype(int).tolist() for name in weekly}},
    }


if __name__ == "__main__":
    prices = data.load()
    table, columns = build_table(prices)
    MODEL_DIR.mkdir(exist_ok=True)
    report, final = {}, {"trained_up_to": str(table["date"].max().date()), "holds": {}}
    for hold, label in HOLDS.items():
        r = report[hold] = summarise(take_exam(table, columns, hold, EXAM_YEARS), hold, prices[data.FUND]["close"])
        final["holds"][hold] = fit(table[table[f"result_{hold}"].notna()], columns, hold)
        print(f"{label:8s} right {r['right']:.1%} (likely {r['right_range'][0]:.1%} to {r['right_range'][1]:.1%}), "
              f"always giving the usual answer {r['usual_answer_right']:.1%}, inside 80% range {r['inside_range']:.1%}")
    (MODEL_DIR / "model.json").write_text(json.dumps(final, indent=1), encoding="utf-8")
    (MODEL_DIR / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
