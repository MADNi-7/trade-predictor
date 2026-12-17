"""Gets daily share prices from Yahoo Finance and keeps them in data/prices.parquet.

Run this file on its own to refresh every share:  python data.py
"""
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).parent
PRICES_FILE = ROOT / "data" / "prices.parquet"
SHARES = pd.read_csv(ROOT / "shares.csv")

NIFTY, VIX = "^NSEI", "^INDIAVIX"      # market index, and the market "fear" index
FUND = "NIFTYBEES"                     # a fund that simply holds the NIFTY 50, used for comparison
START = datetime(2009, 1, 1, tzinfo=timezone.utc)
IST = timezone(timedelta(hours=5, minutes=30))


OHLC = ["open", "high", "low", "close"]


def _ask_yahoo(symbol, **params):
    """Prices for one of our NSE shares, or for an index, gold, a currency or a token."""
    not_a_share = set("^=") & set(symbol) or symbol.endswith("-USD")
    return yahoo_prices(symbol if not_a_share else f"{symbol}.NS", **params)


def yahoo_prices(ticker, **params):
    """One request to Yahoo, with Yahoo's own name for the share. Returns a table with Indian times as the index."""
    reply = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(ticker)}",
                         params=params, headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
    reply.raise_for_status()
    result = reply.json()["chart"]["result"][0]
    quotes = result["indicators"]["quote"][0]
    times = pd.to_datetime(result["timestamp"], unit="s", utc=True).tz_convert(IST)
    prices = pd.DataFrame({k: quotes[k] for k in [*OHLC, "volume"]}, index=times, dtype=float)
    if "adjclose" in result["indicators"]:
        prices["adjclose"] = result["indicators"]["adjclose"][0]["adjclose"]
    return prices


def fill_recent_gaps(prices, read_hourly):
    """Yahoo is often a day late with daily rows, so rebuild those from hourly prices."""
    recent = prices.index[-6:]
    missing = recent[prices.loc[recent, "close"].isna()]
    if len(missing):
        hourly = read_hourly().dropna(subset=["close"])
        daily = hourly.groupby(hourly.index.normalize().tz_localize(None)).agg(
            {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"})
        for day in missing.intersection(daily.index):
            prices.loc[day, daily.columns] = daily.loc[day]
    return prices


def repair_jumps(prices):
    """Undo price jumps from company splits and bonus shares that Yahoo did not adjust for.

    NSE does not let a share open more than 20% away from its last close. A bigger
    overnight jump is therefore a change in what one share stands for, not a real
    profit or loss. Earlier prices are scaled so that the jump disappears.
    """
    prices = prices.copy()
    overnight = prices["open"] / prices["close"].shift() - 1
    for i in np.flatnonzero(overnight.abs() > 0.205):
        day, before = prices.index[i], prices.index[:i]
        if abs(prices["close"].iloc[i] / prices["open"].iloc[i] - 1) > 0.25:
            prices.loc[day, OHLC] = prices["close"].iloc[i]       # the opening price itself is wrong
        prices.loc[before, OHLC] *= prices["open"].iloc[i] / prices["close"].iloc[i - 1]
    return prices


def split_off_today(prices, clock):
    """Finished days, and today's row on its own if the market is still open (it closes at 3:30 pm)."""
    today = pd.Timestamp(clock.date())
    if today in prices.index and clock.hour * 60 + clock.minute < 15 * 60 + 45:
        return prices.drop(today), prices.loc[today]
    return prices, None


def fetch_with_today(symbol, start=START, clock=None):
    """Finished daily prices, adjusted for dividends, splits and bonus shares, and today's prices so far.

    The second part is None when the market is closed. `clock` is the Indian time to go by.
    """
    prices = _ask_yahoo(symbol, period1=int(start.timestamp()), period2=int(time.time()),
                        interval="1d", events="div,splits")
    prices.index = prices.index.normalize().tz_localize(None)
    prices.index.name = "date"
    prices = prices[~prices.index.duplicated(keep="last")].sort_index()

    # One factor per day, so that open, high, low and close all allow for dividends.
    factor = (prices.pop("adjclose") / prices["close"]).ffill()
    prices = fill_recent_gaps(prices, lambda: _ask_yahoo(symbol, range="5d", interval="60m"))
    prices[OHLC] = prices[OHLC].mul(factor, axis=0)
    prices["dividends"] = factor.ffill()                   # lets the app show prices the way NSE quotes them
    prices = prices[(prices[OHLC] > 0).all(axis=1)]        # drops empty days and zero prices
    if not symbol.startswith("^"):
        prices = repair_jumps(prices[prices["volume"] > 0])
    return split_off_today(prices, clock or datetime.now(IST))


def as_quoted(prices):
    """Prices without the dividend adjustment, so that a 52-week high matches the one on NSE."""
    return prices.assign(**{column: prices[column] / prices["dividends"] for column in OHLC})


def fetch(symbol, start=START):
    """Finished daily prices only. Training uses these."""
    return fetch_with_today(symbol, start)[0]


def refresh_all():
    """Download every share, the two market indexes and the NIFTY 50 fund."""
    frames, missing = [], []
    for symbol in [NIFTY, VIX, FUND, *SHARES["symbol"]]:
        for attempt in range(4):
            try:
                frames.append(fetch(symbol).assign(symbol=symbol).reset_index())
                break
            except (requests.RequestException, KeyError, TypeError) as error:
                print(f"{symbol}: {error}")
                time.sleep(5 * (attempt + 1))
        else:
            missing.append(symbol)
        time.sleep(0.3)
    if missing:
        raise SystemExit(f"Could not get prices for: {', '.join(missing)}")
    table = pd.concat(frames, ignore_index=True)
    PRICES_FILE.parent.mkdir(exist_ok=True)
    table.to_parquet(PRICES_FILE, index=False)
    print(f"Saved {len(table):,} days of prices for {len(frames)} symbols, up to {table['date'].max().date()}")


def load():
    """Saved prices as {symbol: DataFrame}."""
    table = pd.read_parquet(PRICES_FILE)
    return {s: t.drop(columns="symbol").set_index("date") for s, t in table.groupby("symbol")}


if __name__ == "__main__":
    refresh_all()
