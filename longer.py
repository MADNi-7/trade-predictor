"""Counts how often it ended in a profit to buy and simply keep, by how long it was kept.

    python longer.py      (saves models/longer.json; for single shares it needs the exchange's files, so run nse.py first)

Nothing is predicted here. No forecast for a few weeks gives a 90 or 95% chance of a profit, and this shows what came close.
"""
import json

import pandas as pd

from data import OHLC, ROOT, yahoo_prices
from features import TRADE_COST
from quant_data import adjust, known_demergers, read_shares

KEEP = {"1 month": pd.DateOffset(months=1), "1 year": pd.DateOffset(years=1), "3 years": pd.DateOffset(years=3), "5 years": pd.DateOffset(years=5)}
BUSIEST = 100                    # single shares: one of the 100 that traded the most at the time


def results(close, starts, keep):
    """Buy at the close of each start day, and sell on the same date later, or the first market day after it."""
    sell = close.index.searchsorted(starts + keep)
    known = sell < len(close)                                        # the others have not ended yet
    return close.iloc[sell[known]].set_axis(starts[known]) / close.loc[starts[known]] - 1 - TRADE_COST


def summary(outcomes):
    return {"bought": len(outcomes), "profit": round((outcomes > 0).mean(), 4), "lost_half": round((outcomes < -0.5).mean(), 4),
            "middle": round(outcomes.median(), 4), "worst": round(outcomes.min(), 4)}


def whole_market(today):
    """The SENSEX, bought on every day since 1997."""
    close = yahoo_prices("^BSESN", period1=int(pd.Timestamp("1990-01-01").timestamp()), period2=int(today.timestamp()), interval="1d")["close"].dropna()
    close = close.set_axis(close.index.tz_localize(None).normalize()).groupby(level=0).last()
    close = close[close.index < today.normalize()]
    return {"from": str(close.index[0].date()), "to": str(close.index[-1].date()),
            "keep": {name: summary(results(close, close.index, keep)) for name, keep in KEEP.items()}}


def single_shares():
    """One of the busiest shares, bought once a month. A company that stops trading keeps its last price."""
    table = read_shares()
    counts = table.groupby("date").size()
    calendar = pd.DatetimeIndex(sorted(counts.index[counts > 300]))
    close, money = {}, {}
    for symbol, prices in table.groupby("symbol", sort=True):
        if len(prices) < 125:
            continue
        prices = known_demergers(symbol, prices.copy()).set_index("date")
        money[symbol] = (prices["close"] * prices["volume"]).rolling(120, min_periods=100).median().reindex(calendar)
        close[symbol] = adjust(prices[[*OHLC, "volume"]])["close"].reindex(calendar).ffill()
    close, starts = pd.DataFrame(close), calendar[125::21]
    busy = pd.DataFrame(money).loc[starts].rank(axis=1, ascending=False) <= BUSIEST
    return {"from": str(starts[0].date()), "to": str(calendar[-1].date()), "busiest": BUSIEST,
            "keep": {name: summary(results(close, starts, keep).where(busy).stack()) for name, keep in KEEP.items()}}


if __name__ == "__main__":
    answer = {"market": whole_market(pd.Timestamp.now()), "single": single_shares()}
    for name, part in answer.items():
        print(name, part["from"], "to", part["to"])
        for label, row in part["keep"].items():
            print(f"   {label:8s} {row['bought']:6,} bought, {row['profit']:.1%} made a profit, {row['lost_half']:.1%} lost half or more, middle {row['middle']:+.0%}, worst {row['worst']:+.0%}")
    (ROOT / "models" / "longer.json").write_text(json.dumps(answer, indent=1), encoding="utf-8")
