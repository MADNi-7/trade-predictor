"""Every share that traded on NSE on every market day since 2005, from the exchange's own daily files.

Today's list of companies would make any old test look too good, because the ones that failed are missing from it.
These files have them all. The exchange answers computers in India, so run this on your own PC:

    python nse.py          (about 20 minutes the first time, then only the new days; saves data/nse/YEAR.parquet)
"""
import io
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pandas as pd
import requests

from data import ROOT

FOLDER = ROOT / "data" / "nse"
ARCHIVE = "https://nsearchives.nseindia.com/content/"
FIRST_YEAR, NEW_FORMAT = 2005, pd.Timestamp("2024-07-08")
SERIES = ["EQ", "BE", "BZ"]          # normal shares, and the two groups for shares in trouble or under watch
COLUMNS = {"SYMBOL": "symbol", "SERIES": "series", "ISIN": "isin", "OPEN": "open", "HIGH": "high", "LOW": "low", "CLOSE": "close", "TOTTRDQTY": "volume", "TOTTRDVAL": "value",
           "TckrSymb": "symbol", "SctySrs": "series", "OpnPric": "open", "HghPric": "high", "LwPric": "low", "ClsPric": "close", "TtlTradgVol": "volume", "TtlTrfVal": "value"}

web = requests.Session()
web.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"


def address(day):
    if day >= NEW_FORMAT:
        return f"cm/BhavCopy_NSE_CM_0_0_0_{day:%Y%m%d}_F_0000.csv.zip"
    month = f"{day:%b}".upper()
    return f"historical/EQUITIES/{day:%Y}/{month}/cm{day:%d}{month}{day:%Y}bhav.csv.zip"


def read_day(day):
    """All shares of one day, or None on a holiday."""
    for wait in (2, 10, 30, None):
        try:
            reply = web.get(ARCHIVE + address(day), timeout=40)
            if reply.status_code == 404:
                return None
            reply.raise_for_status()
            with zipfile.ZipFile(io.BytesIO(reply.content)) as box:
                table = pd.read_csv(box.open(box.namelist()[0]), skipinitialspace=True)
            table = table.rename(columns=COLUMNS)
            table = table[table["series"].isin(SERIES)].reindex(columns=list(dict.fromkeys(COLUMNS.values())))
            time.sleep(0.25)
            return table.assign(date=day)
        except (requests.RequestException, zipfile.BadZipFile, KeyError):
            if wait is None:
                raise
            time.sleep(wait)


def refresh():
    FOLDER.mkdir(parents=True, exist_ok=True)
    today = pd.Timestamp(date.today())
    for year in range(FIRST_YEAR, today.year + 1):
        file = FOLDER / f"{year}.parquet"
        old = pd.read_parquet(file) if file.exists() else None
        if old is not None and year < today.year:
            continue
        start = pd.Timestamp(year, 1, 1) if old is None else old["date"].max() + pd.Timedelta(days=1)
        # Some special sessions, such as Diwali trading, fall on a weekend
        days = pd.date_range(start, min(today, pd.Timestamp(year, 12, 31)), freq="D" if year >= 2005 else "B")
        with ThreadPoolExecutor(3) as workers:
            tables = [table for table in workers.map(read_day, days) if table is not None and len(table)]
        if tables:
            table = pd.concat(([old] if old is not None else []) + tables, ignore_index=True)
            table.to_parquet(file, index=False)
            print(f"{year}: {table['date'].nunique()} market days, {table['symbol'].nunique():,} shares", flush=True)
    (FOLDER / "renamed.csv").write_bytes(web.get(ARCHIVE + "equities/symbolchange.csv", timeout=40).content)


if __name__ == "__main__":
    refresh()
