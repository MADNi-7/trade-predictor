"""Would a fancier model do better? Tests three kinds on the same unseen years.

  simple         logistic regression, the one the app uses
  trees          gradient boosted trees
  deep learning  three GRU neural networks, averaged, that read the last 60 days in order

Run:  python compare_models.py practice     (used for choosing the model)
      python compare_models.py exam         (only looked at after the choice was made)

Meant to run on Google Colab with a GPU: see train_on_colab.ipynb.
"""
import json
import sys

import numpy as np
import pandas as pd
import torch
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import log_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler

import data
from features import HOLDS
from model import limit_extremes, predict
from train import EXAM_YEARS, MODEL_DIR, PRACTICE_YEARS, build_table, fit, split

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
DAYS_SEEN = 60
DAILY = ["move_1d", "day_range_14d", "close_in_day_range", "volume_vs_usual", "swing_60d", "rsi_14d",
         "beats_market_20d", "market_move_1d", "market_swing_20d", "fear_index"]


def new_trees():
    return HistGradientBoostingClassifier(learning_rate=0.03, max_iter=200, max_leaf_nodes=8, min_samples_leaf=1000,
                                          l2_regularization=10, max_features=0.5, random_state=0)


class Gru(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.gru = torch.nn.GRU(len(DAILY), 64, batch_first=True)
        self.end = torch.nn.Sequential(torch.nn.Dropout(0.3), torch.nn.Linear(64, len(HOLDS)))

    def forward(self, days):
        return self.end(self.gru(days)[0][:, -1])


def deep_predictions(table, year, networks=3, epochs=4, batch=1024):
    """Chance of profit for one test year, from networks trained only on trades finished before it."""
    start, end = pd.Timestamp(year, 1, 1), pd.Timestamp(year + 1, 1, 1)
    enough_history = (table.groupby("symbol").cumcount() >= DAYS_SEEN - 1).to_numpy()
    finished = np.column_stack([table[f"sell_date_{h}"] < start for h in HOLDS])
    profit = np.column_stack([table[f"result_{h}"] > 0 for h in HOLDS])
    train = np.flatnonzero(enough_history & finished.any(axis=1))
    test = np.flatnonzero(enough_history & (table["date"] >= start) & (table["date"] < end))

    scaler = StandardScaler().fit(table.loc[train, DAILY].to_numpy())
    daily = torch.tensor(limit_extremes(scaler.transform(table[DAILY].to_numpy())), dtype=torch.float32, device=DEVICE)
    answers = torch.tensor(profit, dtype=torch.float32, device=DEVICE)
    known = torch.tensor(finished, dtype=torch.float32, device=DEVICE)
    train_rows, test_rows = torch.tensor(train, device=DEVICE), torch.tensor(test, device=DEVICE)
    window = torch.arange(-DAYS_SEEN + 1, 1, device=DEVICE)

    total = 0
    for seed in range(networks):
        torch.manual_seed(seed)
        net = Gru().to(DEVICE)
        optimiser = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=1e-2)
        for _ in range(epochs):
            for rows in train_rows[torch.randperm(len(train_rows), device=DEVICE)].split(batch):
                loss = torch.nn.functional.binary_cross_entropy_with_logits(
                    net(daily[rows[:, None] + window]), answers[rows], weight=known[rows])
                optimiser.zero_grad()
                loss.backward()
                optimiser.step()
        net.eval()
        with torch.no_grad():
            total += torch.cat([torch.sigmoid(net(daily[rows[:, None] + window])) for rows in test_rows.split(4096)])
    return pd.DataFrame((total / networks).cpu().numpy(), index=test, columns=list(HOLDS))


def compare(table, columns, years):
    parts = {hold: [] for hold in HOLDS}
    for year in years:
        deep = deep_predictions(table, year)
        for hold in HOLDS:
            train, test = split(table, hold, year)
            test = test[test.index.isin(deep.index)]
            profit = train[f"result_{hold}"] > 0
            parts[hold].append(pd.DataFrame({
                "profit": test[f"result_{hold}"] > 0,
                "usual": profit.mean(),                  # no model: the same chance for every trade
                "simple": predict(fit(train, columns, hold), test)["chance"],
                "trees": new_trees().fit(train[columns].to_numpy(), profit).predict_proba(test[columns].to_numpy())[:, 1],
                "deep": deep.loc[test.index, hold]}))
    scores = {}
    for hold, rows in ((hold, pd.concat(p)) for hold, p in parts.items()):
        scores[hold] = {name: {"right": float(((rows[name] > 0.5) == rows["profit"]).mean()),
                               "auc": float(roc_auc_score(rows["profit"], rows[name])),
                               "log_loss": float(log_loss(rows["profit"], rows[name]))}
                        for name in ("usual", "simple", "trees", "deep")}
    return scores


if __name__ == "__main__":
    stage = sys.argv[1]
    print("Running on", torch.cuda.get_device_name() if DEVICE == "cuda" else "the processor")
    table, columns = build_table(data.load())
    scores = compare(table, columns, {"practice": PRACTICE_YEARS, "exam": EXAM_YEARS}[stage])
    MODEL_DIR.mkdir(exist_ok=True)
    (MODEL_DIR / f"comparison_{stage}.json").write_text(json.dumps(scores, indent=1), encoding="utf-8")
    for hold, models in scores.items():
        print(f"\n{HOLDS[hold]}  (lower error is better)")
        for name, s in models.items():
            print(f"  {name:7s} right {s['right']:.1%}   AUC {s['auc']:.3f}   error {s['log_loss']:.4f}")
