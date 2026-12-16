"""Saves the whole website as plain files in site/, ready for GitHub Pages.

GitHub runs this every 30 minutes while the market is open, and every 12 hours
otherwise: see .github/workflows/publish.yml.
"""
import json
import shutil
import time
from datetime import datetime

from app import NAMES, NO_PRICES, list_answer, setup_answer, share_answer
from data import IST, ROOT

SITE = ROOT / "site"
MOST_MISSING = 8        # if more shares than this fail, stop and leave the old website up


def save(path, answer):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(answer, ensure_ascii=False, allow_nan=False), encoding="utf-8")


def answer_for(symbol, when):
    for wait in (5, 15, 0):
        try:
            return share_answer(symbol, when)
        except NO_PRICES as error:
            print(f"{symbol}: {error}")
            time.sleep(wait)
    return None


if __name__ == "__main__":
    when = datetime.now(IST).isoformat(timespec="minutes")     # one time for the whole run
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "static", SITE)
    ready = {}
    for symbol, name in NAMES.items():
        answer = answer_for(symbol, when)
        if answer:
            save(SITE / "api" / "share" / f"{symbol}.json", answer)
            ready[symbol] = name
        time.sleep(0.3)
    if len(NAMES) - len(ready) > MOST_MISSING:
        raise SystemExit(f"Only {len(ready)} of {len(NAMES)} shares worked, so the website was not updated.")
    save(SITE / "api" / "list.json", list_answer(ready, when))
    save(SITE / "api" / "setup.json", setup_answer(ready, when))
    print(f"Website saved with {len(ready)} shares.")
