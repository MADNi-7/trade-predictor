"""Would a fancier model do better? Tests several kinds on the same unseen years.

  usual          no model: the same chance for every share
  simple         logistic regression, kept careful
  simple, free   logistic regression, allowed to trust what it finds
  trees          gradient boosted trees
  deep           three GRU neural networks, averaged, that read the last 60 days in order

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
from features import DAY_QUESTIONS, HOLDS
from model import chance, limit_extremes
from train import CAREFUL, EXAM_YEARS, FREE, MODEL_DIR, PRACTICE_YEARS, build_table, fit_chance, split

# Each yes-or-no question, and how many days it takes to know the answer.
QUESTIONS = {**{f"profit_{hold}": hold for hold in HOLDS}, **{question: 1 for question in DAY_QUESTIONS}}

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
        self.end = torch.nn.Sequential(torch.nn.Dropout(0.3), torch.nn.Linear(64, len(QUESTIONS)))

    def forward(self, days):
        return self.end(self.gru(days)[0][:, -1])


def deep_chances(table, year, networks=3, epochs=4, batch=1024):
    """Chances for one test year, from networks trained only on what was finished before it."""
    start, end = pd.Timestamp(year, 1, 1), pd.Timestamp(year + 1, 1, 1)
    enough_history = (table.groupby("symbol").cumcount() >= DAYS_SEEN - 1).to_numpy()
    finished = np.column_stack([table[f"sell_date_{days}"] < start for days in QUESTIONS.values()])
    train = np.flatnonzero(enough_history & finished.any(axis=1))
    test = np.flatnonzero(enough_history & (table["date"] >= start) & (table["date"] < end))

    scaler = StandardScaler().fit(table.loc[train, DAILY].to_numpy())
    daily = torch.tensor(limit_extremes(scaler.transform(table[DAILY].to_numpy())), dtype=torch.float32, device=DEVICE)
    answers = torch.tensor(table[list(QUESTIONS)].fillna(0).to_numpy(), dtype=torch.float32, device=DEVICE)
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
    return pd.DataFrame((total / networks).cpu().numpy(), index=test, columns=list(QUESTIONS))


def compare(table, columns, years):
    parts = {question: [] for question in QUESTIONS}
    for year in years:
        deep = deep_chances(table, year)
        for question, days in QUESTIONS.items():
            train, test = split(table, days, year)
            test = test[test.index.isin(deep.index)]
            answer = train[question]
            parts[question].append(pd.DataFrame({
                "answer": test[question],
                "usual": answer.mean(),
                "simple": chance(fit_chance(train, columns, question, CAREFUL), test),
                "simple, free": chance(fit_chance(train, columns, question, FREE), test),
                "trees": new_trees().fit(train[columns].to_numpy(), answer).predict_proba(test[columns].to_numpy())[:, 1],
                "deep": deep.loc[test.index, question]}))
    scores = {}
    for question, rows in ((question, pd.concat(p)) for question, p in parts.items()):
        scores[question] = {name: {"right": float(((rows[name] > 0.5) == rows["answer"]).mean()),
                                   "auc": float(roc_auc_score(rows["answer"], rows[name])),
                                   "log_loss": float(log_loss(rows["answer"], rows[name]))}
                            for name in rows.columns.drop("answer")}
    return scores


if __name__ == "__main__":
    stage = sys.argv[1]
    print("Running on", torch.cuda.get_device_name() if DEVICE == "cuda" else "the processor")
    table, columns = build_table(data.load())
    scores = compare(table, columns, {"practice": PRACTICE_YEARS, "exam": EXAM_YEARS}[stage])
    MODEL_DIR.mkdir(exist_ok=True)
    (MODEL_DIR / f"comparison_{stage}.json").write_text(json.dumps(scores, indent=1), encoding="utf-8")
    for question, models in scores.items():
        print(f"\n{question}  (lower error is better)")
        for name, s in models.items():
            print(f"  {name:13s} right {s['right']:.1%}   AUC {s['auc']:.3f}   error {s['log_loss']:.4f}")
