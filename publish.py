"""Saves the whole website as plain files in site/, ready for GitHub Pages.

GitHub runs this every 30 minutes while the market is open, and every 12 hours
otherwise: see .github/workflows/publish.yml.
"""
import json
import shutil
import time
from datetime import datetime

from app import NO_PRICES, SHARES, gold_answer, market_answer, setup_answer, share_answer
from data import IST, ROOT

SITE = ROOT / "site"
MOST_MISSING = 8        # if more shares than this fail, stop and leave the old website up


def save(name, answer):
    path = SITE / "api" / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(answer, ensure_ascii=False, allow_nan=False), encoding="utf-8")


def patiently(name, make_answer):
    """Tries three times, because Yahoo is sometimes busy."""
    for wait in (5, 15, 0):
        try:
            return make_answer()
        except NO_PRICES as error:
            print(f"{name}: {error}")
            time.sleep(wait)
    return None


if __name__ == "__main__":
    when = datetime.now(IST).isoformat(timespec="minutes")     # one time for the whole run
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "static", SITE)
    ready = []
    for symbol in SHARES.index:
        answer = patiently(symbol, lambda: share_answer(symbol, when))
        if answer:
            save(f"share/{symbol}", answer)
            ready.append(symbol)
        time.sleep(0.3)
    if len(SHARES) - len(ready) > MOST_MISSING:
        raise SystemExit(f"Only {len(ready)} of {len(SHARES)} shares worked, so the website was not updated.")
    for name, make_answer in {"gold": lambda: gold_answer(when), "market": lambda: market_answer(ready, when),
                              "setup": setup_answer}.items():
        answer = patiently(name, make_answer)
        if not answer:
            raise SystemExit(f"Could not make {name}, so the website was not updated.")
        save(name, answer)
    print(f"Website saved with {len(ready)} shares.")
