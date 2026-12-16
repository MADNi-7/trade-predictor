"""The web app. Start it with  python app.py  and open http://localhost:5000

It only uses the finished model in models/. Training happens on Google Colab.
The live website shows the same answers, saved as files by publish.py.
"""
import json
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import requests
from flask import Flask, jsonify

import data
from features import HOLDS, TRADE_COST, make_features, make_market_features
from model import predict

app = Flask(__name__, static_folder="static", static_url_path="")
NAMES = data.SHARES.set_index("symbol")["name"].to_dict()


def read_json(name):
    return json.loads((data.ROOT / "models" / name).read_text(encoding="utf-8"))


MODEL, REPORT, COMPARISON = read_json("model.json"), read_json("report.json"), read_json("comparison_exam.json")


@lru_cache(maxsize=300)
def recent_prices(symbol, hour):
    """About two years of prices. Passing the current hour makes the saved copy expire."""
    return data.fetch(symbol, datetime.now(timezone.utc) - timedelta(days=800))


def setup_answer(names=NAMES):
    """Everything the page needs before a share is picked."""
    shares = [{"symbol": s, "name": n} for s, n in sorted(names.items(), key=lambda item: item[1].lower())]
    return {"shares": shares, "holds": HOLDS, "cost": TRADE_COST, "report": REPORT, "comparison": COMPARISON,
            "trained_up_to": MODEL["trained_up_to"]}


def share_answer(symbol):
    """The latest prices of one share, and what the model says for each holding time."""
    hour = datetime.now().strftime("%Y%m%d%H")
    prices = recent_prices(symbol, hour)
    market = make_market_features(recent_prices(data.NIFTY, hour), recent_prices(data.VIX, hour))
    today = make_features(prices, market).iloc[[-1]]
    if today.isna().any(axis=None):
        raise ValueError(f"{symbol} does not have enough price history")
    return {
        "name": NAMES[symbol],
        "history": [[str(day.date()), round(price, 2)] for day, price in prices["close"].iloc[-120:].items()],
        "holds": {hold: predict(MODEL["holds"][str(hold)], today).iloc[0].to_dict() for hold in HOLDS},
    }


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
        return jsonify(share_answer(symbol))
    except (requests.RequestException, KeyError, TypeError, IndexError, ValueError):
        app.logger.exception("Could not check %s", symbol)
        return jsonify(error="No prices right now"), 503


if __name__ == "__main__":
    app.run(port=5000)
