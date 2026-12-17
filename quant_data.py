"""Turns the exchange's daily files into one table for testing: every share, every week, with its signals and what happened next.

    python nse.py            (first, to collect the files)
    python quant_data.py     (saves data/quant.parquet, about 10 MB, for train_quant.py on Google Colab)

Nothing is trained here. Shares that later failed or were taken over are in the table for as long as they traded.
"""
import numpy as np
import pandas as pd

from data import OHLC, ROOT, yahoo_prices
from nse import FOLDER
from quant import HISTORY, MONTH, SIGNALS, UNIVERSE, WEEK, make_signals, rank

LEAST_PRICE = 5.0                        # rupees; cheaper shares jump by whole percents with every tick
GAP = 0.205                              # no share may open further than 20% from its last close
DEMERGERS = {("ADANIENT", "2015-06-03"): 0.1705}     # split into several companies, with an opening price that hid it: new price / old


def read_shares():
    """All days of all companies, with today's name for those that changed it."""
    table = pd.concat([pd.read_parquet(file) for file in sorted(FOLDER.glob("*.parquet"))], ignore_index=True)
    funds = set(table.loc[table["isin"].str.startswith("INF", na=False), "symbol"])           # gold and index funds
    table = table[~table["symbol"].isin(funds) & ~table["symbol"].str.contains(r"BEES$|ETF|LIQUID", regex=True)]

    renamed = pd.read_csv(FOLDER / "renamed.csv", header=None, names=["name", "old", "new", "date"], encoding="latin-1", skipinitialspace=True)
    renamed["date"] = pd.to_datetime(renamed["date"], format="%d-%b-%Y", errors="coerce")
    last = table.groupby("symbol")["date"].max()
    for _, change in renamed.dropna().sort_values("date").iterrows():
        old, new = change["old"].strip(), change["new"].strip()
        # Only if the old name really stopped around that day. Some names were used again by another company.
        if old in last.index and abs((last[old] - change["date"]).days) < 30:
            table.loc[table["symbol"] == old, "symbol"] = new
            last[new] = max(last.get(new, last[old]), last[old])
            last = last.drop(old)
    order = table["series"].map({"EQ": 0, "BE": 1, "BZ": 2})
    table = table.assign(order=order).sort_values(["symbol", "date", "order"]).drop_duplicates(["symbol", "date"])
    table = table[(table[OHLC] > 0).all(axis=1) & (table["volume"] > 0)]
    return table.drop(columns=["order", "isin", "value"])


def adjust(prices):
    """Undoes splits, bonus shares and demergers: what looks like an overnight move that the rules do not allow."""
    gap = prices["open"] / prices["close"].shift()
    broken = (gap > 1 + GAP) | (gap < 1 - GAP)
    factor = gap.where(broken, 1.0).fillna(1.0)
    later = factor[::-1].cumprod()[::-1].shift(-1, fill_value=1.0)       # everything that still comes after this day
    out = prices.copy()
    out[OHLC] = out[OHLC].mul(later, axis=0)
    out["volume"] = out["volume"] / later
    return out


def known_demergers(symbol, prices):
    """Puts the few demergers that adjust() cannot see on the new scale."""
    for (name, day), ratio in DEMERGERS.items():
        if name == symbol:
            before = prices["date"] < pd.Timestamp(day)
            prices.loc[before, OHLC] *= ratio
            prices.loc[prices["date"] == pd.Timestamp(day), ["open", "high"]] = prices.loc[prices["date"] == pd.Timestamp(day), "close"].iloc[0]
    return prices


def one_share(prices, calendar):
    """Signals for each week, and the results of buying at the next day's opening price."""
    prices = prices.set_index("date")
    paid = prices["close"]                                    # as it was that day; adjusted prices know about later splits
    prices = adjust(prices[[*OHLC, "volume"]])
    signals = make_signals(prices)
    signals["price"] = paid
    signals["days"] = np.arange(1, len(prices) + 1)

    # On the calendar of all market days. A share that does not trade keeps its last price.
    last_day = prices.index[-1]
    close = prices["close"].reindex(calendar).ffill()
    opens = prices["open"].reindex(calendar).fillna(close)
    traded = prices["volume"].reindex(calendar).notna()
    locked = (prices["high"] == prices["low"]).reindex(calendar).fillna(True)
    start = opens.shift(-1)
    out = signals.reindex(calendar).assign(
        week=opens.shift(-1 - WEEK) / start - 1, month=opens.shift(-1 - MONTH) / start - 1,
        free=traded.shift(-1, fill_value=False) & ~locked.shift(-1, fill_value=True).astype(bool),
        gone=calendar > last_day)
    return out


def main():
    table = read_shares()
    calendar = pd.DatetimeIndex(sorted(table["date"].unique()))
    counts = table.groupby("date").size()
    calendar = calendar[calendar.isin(counts.index[counts > 300])]
    print(f"{table['symbol'].nunique():,} companies, {len(calendar):,} market days, {calendar[0].date()} to {calendar[-1].date()}")
    weeks = calendar[HISTORY::WEEK]
    parts, names = [], []
    for number, (symbol, prices) in enumerate(table.groupby("symbol", sort=True)):
        if len(prices) < HISTORY:
            continue
        rows = one_share(known_demergers(symbol, prices.copy()), calendar).loc[weeks]
        # Results are kept for every week after the first score, so that a held share can be followed to its end
        first = rows["days"].ge(HISTORY).idxmax()
        if not rows["days"].ge(HISTORY).any():
            continue
        rows = rows[(rows.index >= first) & ~rows["gone"]]
        parts.append(rows.assign(share=number).rename_axis("date").reset_index())
        names.append((number, symbol, prices["date"].iloc[-1]))
    rows = pd.concat(parts, ignore_index=True)
    rows["listed"] = rows["trend_year"].notna() & rows["days"].ge(HISTORY) & rows["price"].ge(LEAST_PRICE)
    busiest = rows["size"].where(rows["listed"]).groupby(rows["date"]).rank(ascending=False)
    rows["listed"] &= busiest <= UNIVERSE
    rows["busy_place"] = busiest.where(rows["listed"]).fillna(0).astype("int16")
    ranks = rows[rows["listed"]].groupby("date", group_keys=False)[list(SIGNALS)].apply(rank)
    rows[list(SIGNALS)] = (ranks * 250).round().reindex(rows.index).fillna(0).astype("int8")       # -125 to 125, to keep the file small
    for column in ("week", "month"):
        rows[column] = rows[column].round(4).astype("float32")

    index = pd.DataFrame({name: yahoo_prices(symbol, period1=1104537600, period2=int(pd.Timestamp.now().timestamp()), interval="1d").dropna(subset=["close"])["close"].pipe(
        lambda close: close.set_axis(close.index.normalize().tz_localize(None))).groupby(level=0).last() for name, symbol in (("nifty50", "^NSEI"), ("nifty500", "^CRSLDX"))})
    index = index.reindex(calendar).ffill()
    out = rows[["date", "share", *SIGNALS, "busy_place", "listed", "free", "week", "month"]].sort_values(["date", "share"]).reset_index(drop=True)
    out.to_parquet(ROOT / "data" / "quant.parquet", index=False, compression="zstd")
    index.rename_axis("date").reset_index().to_parquet(ROOT / "data" / "quant_index.parquet", index=False)
    pd.DataFrame(names, columns=["share", "symbol", "last_day"]).to_csv(ROOT / "data" / "quant_names.csv", index=False)
    ended = sum(last < calendar[-1] - pd.Timedelta(days=30) for _, _, last in names)
    print(f"{len(out):,} rows, {len(names):,} companies, of which {ended:,} no longer trade; {(ROOT / 'data' / 'quant.parquet').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
