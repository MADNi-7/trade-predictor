"""Saves the whole website as plain files in site/, ready for GitHub Pages.

GitHub runs this every 30 minutes while the market is open, and every 12 hours
otherwise: see .github/workflows/publish.yml.
"""
import json
import os
import shutil
import time
from datetime import datetime, timedelta

import quant_live
import world
from app import NO_PRICES, SHARES, gold_answer, market_answer, setup_answer, share_answer
from data import IST, ROOT

SITE = ROOT / "site"
MOST_MISSING = 8        # if more shares than this fail, stop and leave the old website up
WORLD_AGE = timedelta(hours=11)     # the list of the whole world is made twice a day, and kept in between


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


def tell_github(name):
    """Tells the next steps on GitHub that something new was made, which must be kept."""
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write(f"{name}=new\n")


def refresh_quant():
    """New scores and portfolios, once after each market day. If anything goes wrong, yesterday's stay."""
    for name, market in quant_live.MARKETS.items():
        try:
            if quant_live.refresh(market):
                tell_github("record")
        except Exception as error:
            print(f"The scores for {name} could not be made, so the old ones stay: {error!r}")
        answer = quant_live.answer(market)
        if answer:
            save(market["model"], answer)


def refresh_world(when):
    """Makes the worldwide list again if it is old. If anything goes wrong, the old one stays and the rest goes on."""
    saved = world.FOLDER / "world.json"
    if saved.exists():
        old = json.loads(saved.read_text(encoding="utf-8"))
        made = old["updated"]
        if "busy_us" in old and datetime.fromisoformat(when) - datetime.fromisoformat(made) < WORLD_AGE:
            return print(f"The worldwide list from {made} is still fresh.")
    try:
        world.main()
        tell_github("world")
    except Exception as error:
        print(f"The worldwide list could not be made, so the old one stays: {error!r}")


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
    refresh_world(when)
    refresh_quant()
    if world.FOLDER.exists():
        shutil.copytree(world.FOLDER, SITE / "api" / "world")
    print(f"Website saved with {len(ready)} shares.")
