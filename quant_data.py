"""Turns the exchange's daily files into one table for testing: every share, every week, with its signals and what happened next.

    python nse.py  and  python quant_data.py in      (India: saves data/quant.parquet, 20 MB)
    python us.py   and  python quant_data.py us      (United States: saves data/quant_us.parquet)

Add the word  look  to print what is unusual in a finished table. Nothing is trained here: that is for train_quant.py on Google Colab. Indian shares that later failed or were taken over
are in the table for as long as they traded. Such American shares are missing, see us.py.
"""
import sys

import numpy as np
import pandas as pd

from data import OHLC, ROOT, yahoo_prices
from nse import FOLDER
from quant import HISTORY, LEAST_PRICE, LEAST_SWING, MONTH, SIGNALS, UNIVERSE, WEEK, make_signals, rank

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
    if "paid" in prices:                                      # Yahoo's prices are adjusted already
        paid, prices = prices["paid"], prices[[*OHLC, "volume"]]
    else:
        paid = prices["close"]                                # as it was that day; adjusted prices know about later splits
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


def read_index(symbols, calendar, zone):
    """Closing values of these indexes."""
    columns = {}
    for name, symbol in symbols.items():
        close = yahoo_prices(symbol, period1=1104537600, period2=int(pd.Timestamp.now().timestamp()), interval="1d")["close"].dropna()
        columns[name] = close.set_axis(close.index.tz_convert(zone).normalize().tz_localize(None)).groupby(level=0).last()
    table = pd.DataFrame(columns)
    return table if calendar is None else table.reindex(calendar).ffill()


def india():
    table = read_shares()
    counts = table.groupby("date").size()
    calendar = pd.DatetimeIndex(sorted(counts.index[counts > 300]))
    index = read_index({"nifty50": "^NSEI", "nifty500": "^CRSLDX"}, calendar, "Asia/Kolkata")
    return ((symbol, known_demergers(symbol, prices.copy())) for symbol, prices in table.groupby("symbol", sort=True)), calendar, index


def united_states():
    table, index = pd.read_parquet(ROOT / "data" / "us.parquet"), read_index({"sp500": "^GSPC"}, None, "America/New_York")
    index = index[index.index <= table["date"].max()]
    return table.drop(columns="symbol").groupby(table["symbol"], sort=True), index.index, index


def build(market):
    shares, calendar, index = {"in": india, "us": united_states}[market]()
    weeks = calendar[HISTORY::WEEK]
    parts, names = [], []
    for number, (symbol, prices) in enumerate(shares):
        if len(prices) < HISTORY:
            continue
        rows = one_share(prices, calendar).loc[weeks]
        if not rows["days"].ge(HISTORY).any():
            continue
        # Results are kept for every week after the first score, so that a held share can be followed to its end
        rows = rows[(rows.index >= rows["days"].ge(HISTORY).idxmax()) & ~rows["gone"]]
        parts.append(rows.assign(share=number).rename_axis("date").reset_index())
        names.append((number, symbol, prices["date"].iloc[-1]))
    rows = pd.concat(parts, ignore_index=True)
    rows["listed"] = rows["trend_year"].notna() & rows["days"].ge(HISTORY) & rows["price"].ge(LEAST_PRICE) & rows["swing"].ge(LEAST_SWING[market])
    busiest = rows["size"].where(rows["listed"]).groupby(rows["date"]).rank(ascending=False)
    rows["listed"] &= busiest <= UNIVERSE
    rows["busy_place"] = busiest.where(rows["listed"]).fillna(0).astype("int16")
    ranks = rows[rows["listed"]].groupby("date", group_keys=False)[list(SIGNALS)].apply(rank)
    rows[list(SIGNALS)] = (ranks * 250).round().reindex(rows.index).fillna(0).astype("int8")       # -125 to 125, to keep the file small
    for column in ("week", "month"):
        rows[column] = rows[column].round(4).astype("float32")

    out = rows[["date", "share", *SIGNALS, "busy_place", "listed", "free", "week", "month"]].sort_values(["date", "share"]).reset_index(drop=True)
    end = "" if market == "in" else f"_{market}"
    out.to_parquet(ROOT / "data" / f"quant{end}.parquet", index=False, compression="zstd")
    index.rename_axis("date").reset_index().to_parquet(ROOT / "data" / f"quant{end}_index.parquet", index=False)
    pd.DataFrame(names, columns=["share", "symbol", "last_day"]).to_csv(ROOT / "data" / f"quant{end}_names.csv", index=False)
    ended = sum(last < calendar[-1] - pd.Timedelta(days=30) for _, _, last in names)
    print(f"{calendar[0].date()} to {calendar[-1].date()}: {len(out):,} rows, {len(names):,} companies, of which {ended:,} no longer trade")


def look(market):
    """Prints what is unusual in a finished table, because faults in the prices show up as impossible weeks."""
    end = "" if market == "in" else f"_{market}"
    table, names = pd.read_parquet(ROOT / "data" / f"quant{end}.parquet"), pd.read_csv(ROOT / "data" / f"quant{end}_names.csv").set_index("share")["symbol"]
    listed = table[table["listed"]]
    years = listed.groupby(listed["date"].dt.year)
    print(pd.DataFrame({"weeks": years["date"].nunique(), "companies": years["share"].nunique(), "average week %": (100 * years["week"].mean()).round(2), "best": years["week"].max(), "worst": years["week"].min()}).to_string())
    for word, rows in (("biggest rises", listed.nlargest(25, "week")), ("biggest falls", listed.nsmallest(12, "week"))):
        print(word, [f"{names[row.share]} {row.date.date()} {row.week:+.0%} (place {row.busy_place})" for row in rows.itertuples()])


if __name__ == "__main__":
    (look if "look" in sys.argv else build)(sys.argv[1])
