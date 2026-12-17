"""Counts what really happened after a million possible tips: was the target reached first, or the stop loss, or neither?

    python nse.py  and  python quant_data.py in      (first)
    python tips_data.py                              (about 10 minutes; saves models/tips.json)

A tip here means: buy one of the 1,000 busiest NSE shares at the next opening price, sell at the target, at the stop loss, or
when the time is up. Distances are counted in the share's own usual daily move, so that calm and jumpy shares can be put
together. It is done for every week since 2006, also for shares that later failed. Nothing is trained: these are counts.
"""
import json

import numpy as np
import pandas as pd

from data import OHLC, ROOT
from quant_data import adjust, known_demergers, read_shares

DAYS = [1, 3, 5, 10, 20, 60]                                     # how long the tip has time, in market days
TARGETS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30]    # in usual daily moves
STOPS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 1000]    # the last one means: no stop loss
LAST_PRACTICE_YEAR = 2020
COUNTED = ("target", "stop", "result", "trades")


def first_day(reached):
    """The first day on which something was reached, counted from 0, or 999 if never. The days are the last axis."""
    return np.where(reached.any(axis=-1), reached.argmax(axis=-1), 999)


def follow(entry, swing, opens, high, low, close, way):
    """Follows many tips at once. way is 1 for buying and -1 for selling first. Returns counts for each time, target and stop."""
    unit = (entry * swing)[:, None]
    opens, close = ((prices - entry[:, None]) / unit * way for prices in (opens, close))
    best, worst = ((high if way > 0 else low) - entry[:, None]) / unit * way, ((low if way > 0 else high) - entry[:, None]) / unit * way
    up = np.stack([first_day(best >= target) for target in TARGETS], axis=1)                     # tip x target
    down = np.stack([first_day(worst <= -stop) for stop in STOPS], axis=1)                       # tip x stop
    row = np.arange(len(entry))
    # A price that opens beyond the target or the stop loss is the price you get
    at_target = np.maximum(np.array(TARGETS), opens[row[:, None], np.minimum(up, opens.shape[1] - 1)])
    at_stop = np.minimum(-np.array(STOPS), opens[row[:, None], np.minimum(down, opens.shape[1] - 1)])
    out = np.zeros((len(DAYS), len(TARGETS), len(STOPS), len(COUNTED)))
    up, down = up[:, :, None], down[:, None, :]
    won, lost = up < down, down <= up                             # both on one day counts as a loss, because the order is not known
    for number, days in enumerate(DAYS):
        hit, stopped = won & (up < days), lost & (down < days)
        result = np.where(hit, at_target[:, :, None], np.where(stopped, at_stop[:, None, :], close[:, days - 1][:, None, None]))
        out[number] = np.stack([hit.sum(0), stopped.sum(0), result.sum(0), np.full(hit.shape[1:], len(entry))], axis=-1)
    return out


def windows(values, starts, length):
    return np.lib.stride_tricks.sliding_window_view(values, length)[starts]


def count():
    listed = pd.read_parquet(ROOT / "data" / "quant.parquet", columns=["date", "share", "listed"]).query("listed")
    names = pd.read_csv(ROOT / "data" / "quant_names.csv").set_index("share")["symbol"]
    weeks = {names[share]: dates["date"].to_numpy() for share, dates in listed.groupby("share")}
    longest, periods = max(DAYS), ("practice", "exam")
    totals = {period: {way: np.zeros((len(DAYS), len(TARGETS), len(STOPS), len(COUNTED))) for way in (1, -1)} for period in periods}
    table = read_shares()
    end = table["date"].max()
    for symbol, prices in table.groupby("symbol", sort=True):
        if symbol not in weeks:
            continue
        prices = adjust(known_demergers(symbol, prices.copy()).set_index("date")[[*OHLC, "volume"]])
        swing = prices["close"].pct_change().rolling(60).std().to_numpy()
        at = prices.index.get_indexer(weeks[symbol])
        at = at[(at >= 0)]
        values = {name: prices[name].to_numpy() for name in OHLC}
        if prices.index[-1] < end - pd.Timedelta(days=30):         # a share that died stays at its last price
            values = {name: np.concatenate([column, np.full(longest + 1, values["close"][-1])]) for name, column in values.items()}
        at = at[(at + 1 + longest <= len(values["close"])) & (at + 1 < len(prices)) & (swing[at] > 0.002)]
        years = prices.index.year.to_numpy()[at]
        for period, chosen in (("practice", at[years <= LAST_PRACTICE_YEAR]), ("exam", at[years > LAST_PRACTICE_YEAR])):
            if len(chosen):
                paths = [windows(values[name], chosen + 1, longest) for name in OHLC]
                for way in (1, -1):
                    totals[period][way] += follow(values["open"][chosen + 1], swing[chosen], *paths, way)
    return totals


def shares_of(total):
    """Counts as parts of all trades: target first, stop loss first, and the average result in usual daily moves."""
    trades = np.maximum(total[..., 3:4], 1)
    return total[..., :3] / trades


def exam(totals):
    """Were chances counted up to 2020 still true from 2021 on? Every combination that a real tip could have is one test."""
    said, happened, weight = [], [], []
    for way in (1, -1):
        before, after = shares_of(totals["practice"][way]), shares_of(totals["exam"][way])
        said.append(before[..., 0].ravel()); happened.append(after[..., 0].ravel())
    said, happened = np.concatenate(said), np.concatenate(happened)
    real = (said > 0.02) & (said < 0.98)
    said, happened = said[real], happened[real]
    groups = []
    for low in np.arange(0, 1, 0.1):
        inside = (said >= low) & (said < low + 0.1)
        if inside.any():
            groups.append({"low": round(float(low), 1), "said": float(said[inside].mean()), "happened": float(happened[inside].mean()), "kinds": int(inside.sum())})
    off = np.abs(said - happened)
    return {"groups": groups, "kinds": int(real.sum()), "usual_error": float(off.mean()), "worst_error": float(off.max()), "trades": int(totals["exam"][1][0, 0, 0, 3])}


def main():
    totals = count()
    test = exam(totals)
    everything = {way: shares_of(totals["practice"][way] + totals["exam"][way]) for way in (1, -1)}
    trades = int(totals["practice"][1][0, 0, 0, 3] + totals["exam"][1][0, 0, 0, 3])
    answer = {"days": DAYS, "targets": TARGETS, "stops": STOPS, "trades": trades, "test": test,
              **{name: np.round(everything[way], 4).tolist() for name, way in (("buy", 1), ("sell", -1))}}
    (ROOT / "models" / "tips.json").write_text(json.dumps(answer, separators=(",", ":")), encoding="utf-8")
    print(f"{trades:,} trades. Test on 2021 to 2026: usually {test['usual_error']:.1%} off, at worst {test['worst_error']:.1%}")
    for group in test["groups"]:
        print(f"  said {group['said']:.0%}, happened {group['happened']:.0%}  ({group['kinds']} kinds of tips)")


if __name__ == "__main__":
    main()
