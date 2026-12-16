"""The web app. Start it with  python app.py  and open http://localhost:5000

It only uses the finished model in models/. Training happens on Google Colab.
The live website shows the same answers, saved as files by publish.py.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import pandas as pd
import requests
from flask import Flask, jsonify

import data
from features import (DAY_QUESTIONS, HOLDS, JUMP, PICKS, TARGETS, TRADE_COST, make_day_outcomes, make_features,
                      make_market_features)
from model import chance, nearly_sure_target, predict_trade, reach_target

app = Flask(__name__, static_folder="static", static_url_path="")
NAMES = data.SHARES.set_index("symbol")["name"].to_dict()
NO_PRICES = (requests.RequestException, KeyError, TypeError, IndexError, ValueError)


def read_json(name):
    return json.loads((data.ROOT / "models" / name).read_text(encoding="utf-8"))


MODEL, REPORT, COMPARISON = read_json("model.json"), read_json("report.json"), read_json("comparison_exam.json")


def two_years(symbol):
    return data.fetch(symbol, datetime.now(timezone.utc) - timedelta(days=800))


# Downloads are kept for as long as `when` stays the same: the current hour here, one whole run in publish.py.
@lru_cache(maxsize=2)
def read_market(when):
    return make_market_features(two_years(data.NIFTY), two_years(data.VIX))


@lru_cache(maxsize=200)
def read_share(symbol, when):
    prices = two_years(symbol)
    table = make_features(prices, read_market(when))
    if table.iloc[-1].isna().any():
        raise ValueError(f"{symbol} does not have enough price history")
    return prices, table


def this_hour():
    return datetime.now().strftime("%Y%m%d%H")


def setup_answer(names=NAMES):
    """Everything the page needs before a share is picked."""
    shares = [{"symbol": s, "name": n} for s, n in sorted(names.items(), key=lambda item: item[1].lower())]
    return {"updated": datetime.now(data.IST).isoformat(timespec="minutes"), "trained_up_to": MODEL["trained_up_to"],
            "shares": shares, "holds": HOLDS, "cost": TRADE_COST, "jump": JUMP,
            "report": REPORT, "comparison": COMPARISON}


def trade_answer(hold, today):
    """What the model says about one holding time."""
    numbers, swing = MODEL["holds"][str(hold)], today["swing_60d"].iloc[0]
    targets = [dict(zip(("target", "chance", "missed"), (target, *reach_target(numbers, swing, target))))
               for target in TARGETS]
    sure = nearly_sure_target(numbers, swing)
    return {**predict_trade(numbers, today).iloc[0].to_dict(), "targets": targets,
            "sure": {"target": sure, "missed": reach_target(numbers, swing, sure)[1]}}


def share_answer(symbol, when):
    """The latest prices of one share, and what the model says for each holding time."""
    prices, table = read_share(symbol, when)
    return {
        "name": NAMES[symbol],
        "history": [[str(day.date()), round(price, 2)] for day, price in prices["close"].iloc[-120:].items()],
        "holds": {hold: trade_answer(hold, table.iloc[[-1]]) for hold in HOLDS},
    }


def list_answer(symbols, when):
    """The shares most likely to jump on the next market day, and how the lists since training turned out."""
    parts = []
    for symbol in symbols:
        prices, table = read_share(symbol, when)
        new = table[table.index >= MODEL["trained_up_to"]]          # days the model has never learnt from
        chances = {f"{question}_chance": chance(MODEL["day"][question], new) for question in DAY_QUESTIONS}
        parts.append(make_day_outcomes(prices).loc[new.index].assign(symbol=symbol, price=prices["close"], **chances))
    rows = pd.concat(parts).reset_index()
    listed = rows[rows.groupby("date")["jumped_chance"].rank(ascending=False, method="first") <= PICKS]

    latest = listed[listed["date"] == listed["date"].max()].sort_values("jumped_chance", ascending=False)
    answer = {"after": str(latest["date"].iloc[0].date()), "record": None,
              "shares": [{"symbol": row["symbol"], "name": NAMES[row["symbol"]], "price": row["price"],
                          **{question: row[f"{question}_chance"] for question in DAY_QUESTIONS}}
                         for _, row in latest.iterrows()]}
    finished, finished_list = rows.dropna(), listed.dropna()
    if len(finished):
        answer["record"] = {"days": finished["date"].nunique(), "listed": len(finished_list),
                            "listed_jumped": int(finished_list["jumped"].sum()), "any_share": finished["jumped"].mean()}
    return answer


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.get("/api/setup.json")
def setup():
    return jsonify(setup_answer())


@app.get("/api/share/<symbol>.json")
def share(symbol):
    if symbol not in NAMES:
        return jsonify(error="Unknown share"), 404
    try:
        return jsonify(share_answer(symbol, this_hour()))
    except NO_PRICES:
        app.logger.exception("Could not check %s", symbol)
        return jsonify(error="No prices right now"), 503


@app.get("/api/list.json")
def daily_list():
    when = this_hour()
    try:
        read_market(when)
        with ThreadPoolExecutor(8) as workers:                      # all 80 shares, a few at a time
            list(workers.map(lambda symbol: read_share(symbol, when), NAMES))
        return jsonify(list_answer(NAMES, when))
    except NO_PRICES:
        app.logger.exception("Could not make the daily list")
        return jsonify(error="No prices right now"), 503


if __name__ == "__main__":
    app.run(port=5000)
