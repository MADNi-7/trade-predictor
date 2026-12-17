"""Tests the gold forecast on years it has never seen, then trains the final version for the app.

Run:  python train_gold.py practice      (2015 to 2020, used for choosing settings)
      python train_gold.py exam          (2021 to 2026, the results shown in the app; also saves the model)

Meant to run on Google Colab: see train_on_colab.ipynb.
"""
import json
import sys

import pandas as pd
from sklearn.metrics import log_loss

from features import HOLDS
from gold import forecast, make_gold_features, make_gold_outcomes, read_daily
from ranges import check_ranges, fit_ranges
from train import CAREFUL, EXAM_YEARS, FREE, MODEL_DIR, PRACTICE_YEARS, fit_chance, likely_range

GOLD_TRUST = CAREFUL          # chosen on the practice years


def build(hold, table):
    features = make_gold_features(table)
    return features.join(make_gold_outcomes(table, hold)).dropna(subset=list(features.columns)), list(features.columns)


def fit_gold(rows, columns, trust):
    return {**fit_chance(rows, columns, "went_up", trust), "range": fit_ranges(rows["change"], rows["swing_60d"])}


def exam(rows, columns, years, trust):
    """Each year is predicted using only what was already known before it began."""
    parts = []
    for year in years:
        start, end = pd.Timestamp(year, 1, 1), pd.Timestamp(year + 1, 1, 1)
        past = rows[rows["end_date"] < start]
        test = rows[(rows.index >= start) & (rows.index < end) & rows["end_date"].notna()]
        out = forecast(fit_gold(past, columns, trust), test).join(test[["change", "went_up", "swing_60d"]])
        parts.append(out.assign(usual=past["went_up"].mean()))
    return pd.concat(parts)


def report(result):
    right = ((result["chance"] > 0.5) == result["went_up"]).astype(float)
    return {"days": len(result), "from": str(result.index[0].date()), "to": str(result.index[-1].date()),
            "went_up": result["went_up"].mean(), "right": right.mean(),
            "right_range": likely_range(right.groupby(result.index.to_period("M"))),
            "usual_answer_right": ((result["usual"] > 0.5) == result["went_up"]).mean(),
            "ranges": check_ranges(result, result["change"], result["swing_60d"], result.index.to_series()),
            "log_loss": log_loss(result["went_up"], result["chance"]),
            "usual_log_loss": log_loss(result["went_up"], result["usual"])}


if __name__ == "__main__":
    stage = sys.argv[1]
    table = read_daily(pd.Timestamp("2004-01-01"))
    print(f"{len(table):,} days of gold prices, {table.index[0].date()} to {table.index[-1].date()}")
    saved = {"trained_up_to": str(table.index[-1].date()), "holds": {}, "report": {}}
    for hold, label in HOLDS.items():
        rows, columns = build(hold, table)
        tries = {"careful": CAREFUL, "free": FREE} if stage == "practice" else {"chosen": GOLD_TRUST}
        for name, trust in tries.items():
            r = report(exam(rows, columns, PRACTICE_YEARS if stage == "practice" else EXAM_YEARS, trust))
            print(f"{label:8s} {name:8s} right {r['right']:.1%} (likely {r['right_range'][0]:.0%} to {r['right_range'][1]:.0%}), "
                  f"usual answer {r['usual_answer_right']:.1%}, went up {r['went_up']:.1%}, inside the ranges " + ", ".join(f"{sure}: {test['inside']:.1%}" for sure, test in r["ranges"].items()) + ", "
                  f"error {r['log_loss']:.4f} (usual {r['usual_log_loss']:.4f})")
        saved["holds"][hold] = fit_gold(rows[rows["end_date"].notna()], columns, GOLD_TRUST)
        saved["report"][hold] = r
    if stage == "exam":
        MODEL_DIR.mkdir(exist_ok=True)
        (MODEL_DIR / "gold.json").write_text(json.dumps(saved, indent=1), encoding="utf-8")
