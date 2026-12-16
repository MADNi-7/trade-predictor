"""Saves the whole website as plain files in site/, ready for GitHub Pages.

GitHub runs this every weekday evening: see .github/workflows/publish.yml.
"""
import json
import shutil
import time

import requests

from app import NAMES, setup_answer, share_answer
from data import ROOT

SITE = ROOT / "site"
MOST_MISSING = 8        # if more shares than this fail, stop and leave yesterday's website up


def save(path, answer):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(answer, ensure_ascii=False, allow_nan=False), encoding="utf-8")


def answer_for(symbol):
    for wait in (5, 15, 0):
        try:
            return share_answer(symbol)
        except (requests.RequestException, KeyError, TypeError, IndexError, ValueError) as error:
            print(f"{symbol}: {error}")
            time.sleep(wait)
    return None


if __name__ == "__main__":
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(ROOT / "static", SITE)
    ready = {}
    for symbol, name in NAMES.items():
        answer = answer_for(symbol)
        if answer:
            save(SITE / "api" / "share" / f"{symbol}.json", answer)
            ready[symbol] = name
        time.sleep(0.3)
    if len(NAMES) - len(ready) > MOST_MISSING:
        raise SystemExit(f"Only {len(ready)} of {len(NAMES)} shares worked, so the website was not updated.")
    save(SITE / "api" / "setup.json", setup_answer(ready))
    print(f"Website saved with {len(ready)} shares.")
