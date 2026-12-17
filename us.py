"""Prices since 2005 of every ordinary US share on the site that is listed on a big US exchange, from Yahoo.

Unlike nse.py this has a hole: companies that failed or were bought are missing, because Yahoo forgets them. A test on this
data looks better than it should. train_quant.py measures how much, by leaving out such companies in India too.

    python us.py          (much faster on Google Colab than at home; saves data/us.parquet)
"""
import json
import re
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

import world
from data import OHLC, ROOT

FILE = ROOT / "data" / "us.parquet"
EXCHANGES = {"NYQ", "NMS", "NGM", "NCM", "ASE"}          # New York, the three Nasdaq groups and NYSE American; not the street market
LIST = "https://madni-7.github.io/trade-predictor/api/world/world.json"
SINCE = 1104537600                                       # 1 January 2005
# Bond funds, and companies that hold only cash until they buy another one. Their prices hardly move, so they are no real choice.
NO_COMPANY = re.compile(r"\b(funds?|muni\w*|municipal|acquisition (corp\w*|co\w*|inc|limited|holdings)|income trust|term trust|bdc|lending corp\w*|physical \w+|"
                        r"credit opportunities|strategic income|high income|dividend & income|preferred (&|and) income|opportunities trust)\b", re.IGNORECASE)


def ordinary(symbols):
    """Those of these US symbols that are ordinary shares on a big exchange."""
    quotes = {quote["symbol"]: quote for quote in world.Yahoo().listings("us")}
    return [symbol for symbol in symbols if symbol in quotes and quotes[symbol].get("exchange") in EXCHANGES
            and not NO_COMPANY.search(quotes[symbol].get("longName") or quotes[symbol].get("shortName") or "")]


def read_share(symbol):
    """All days of one share. `paid` is the price people really paid that day, before later splits."""
    for wait in (3, 15, 40, None):
        try:
            reply = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}", timeout=40, headers={"User-Agent": "Mozilla/5.0"},
                                 params={"period1": SINCE, "period2": int(pd.Timestamp.now().timestamp()), "interval": "1d", "events": "splits"})
            if reply.status_code == 404:
                return None
            reply.raise_for_status()
            result = reply.json()["chart"]["result"][0]
            days = pd.to_datetime(result["timestamp"], unit="s", utc=True).tz_convert("America/New_York").normalize().tz_localize(None)
            table = pd.DataFrame({name: result["indicators"]["quote"][0][name] for name in (*OHLC, "volume")}, index=days, dtype=float)
            table = table[~table.index.duplicated(keep="last")]
            later = pd.Series(1.0, index=table.index)
            for split in result.get("events", {}).get("splits", {}).values():
                day = pd.Timestamp(split["date"], unit="s", tz="UTC").tz_convert("America/New_York").normalize().tz_localize(None)
                later[later.index < day] *= split["numerator"] / split["denominator"]
            table["paid"] = table["close"] * later
            table = table[(table[OHLC] > 0).all(axis=1) & (table["volume"] > 0)]
            return table.rename_axis("date").reset_index().assign(symbol=symbol)
        except (requests.RequestException, KeyError, TypeError, IndexError, ValueError, ZeroDivisionError):
            if wait is None:
                return None
            world.time.sleep(wait)


def main():
    local = world.FOLDER / "world.json"
    companies = json.loads(local.read_text(encoding="utf-8") if local.exists() else requests.get(LIST, timeout=60).text)["companies"]
    symbols = ordinary([company[0] for company in companies if company[2] == "us"])
    print(f"{len(symbols):,} shares", flush=True)
    tables = []
    FILE.parent.mkdir(exist_ok=True)
    with ThreadPoolExecutor(12) as workers:
        for number, table in enumerate(workers.map(read_share, symbols), 1):
            if table is not None and len(table) > 250:
                tables.append(table)
            if number % 500 == 0:
                print(f"{number:,} read, {len(tables):,} with enough days", flush=True)
    pd.concat(tables, ignore_index=True).astype({name: "float32" for name in (*OHLC, "paid")}).to_parquet(FILE, index=False)
    print(f"Saved {len(tables):,} shares, {FILE.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
