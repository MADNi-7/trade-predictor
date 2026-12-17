"""Bhaav's server. Start it with  python app.py  and open http://localhost:5000

It only uses the finished models in models/. Training happens on Google Colab.
The live website shows the same answers, saved as files by publish.py.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from functools import lru_cache

import pandas as pd
import requests
from flask import Flask, Response, jsonify, send_from_directory

import data
import gold
import quant_live
from features import (DAY_QUESTIONS, HOLDS, JUMP, PICKS, TARGETS, TRADE_COST, make_day_outcomes, make_features,
                      make_market_features)
from model import chance, nearly_sure_target, predict_trade, reach_target
from ranges import SURE

app = Flask(__name__, static_folder="static", static_url_path="")
app.json.sort_keys = False              # keep answers in the order they are written
SHARES = data.SHARES.set_index("symbol")
NO_PRICES = (requests.RequestException, KeyError, TypeError, IndexError, ValueError)
INDEXES = {"^NSEI": "NIFTY 50", "^BSESN": "SENSEX", "^NSEBANK": "Bank NIFTY", "^INDIAVIX": "India VIX"}
CHART_DAYS = 250


def read_json(name):
    return json.loads((data.ROOT / "models" / name).read_text(encoding="utf-8"))


MODEL, REPORT, COMPARISON, GOLD, LONGER = (read_json(f"{name}.json") for name in ("model", "report", "comparison_exam", "gold", "longer"))


# ---------- Reading prices ----------
# `when` is the Indian time the prices are for. Downloads are kept for as long as it stays the same:
# half an hour in this app, one whole run in publish.py.

def two_years(symbol, when):
    clock = datetime.fromisoformat(when)
    return data.fetch_with_today(symbol, clock - timedelta(days=800), clock)


@lru_cache(maxsize=2)
def read_market(when):
    return make_market_features(two_years(data.NIFTY, when)[0], two_years(data.VIX, when)[0])


@lru_cache(maxsize=200)
def read_share(symbol, when):
    """Finished days, their features, and today's prices so far. The model only ever sees finished days."""
    prices, today = two_years(symbol, when)
    table = make_features(prices, read_market(when))
    if table.iloc[-1].isna().any():
        raise ValueError(f"{symbol} does not have enough price history")
    return prices, table, today


def to_show(prices, today):
    """Prices as NSE quotes them, with today's unfinished row added back on. Never used by the model."""
    return data.as_quoted(prices if today is None else pd.concat([prices, today.to_frame().T]))


def change_over(close, days):
    return close.iloc[-1] / close.iloc[-1 - days] - 1


# ---------- Answers for the pages ----------

def setup_answer():
    """Things that change only when the model is trained again."""
    return {"trained_up_to": MODEL["trained_up_to"], "holds": HOLDS, "cost": TRADE_COST, "jump": JUMP, "sure": SURE,
            "longer": LONGER, "report": REPORT, "comparison": COMPARISON, "gold_report": GOLD["report"]}


def index_answer(symbol, when):
    close = to_show(*two_years(symbol, when))["close"]
    return {"symbol": symbol, "name": INDEXES[symbol], "value": close.iloc[-1], "day": change_over(close, 1)}


def quote_answer(symbol, when):
    """One line of the share list."""
    prices, table, today = read_share(symbol, when)
    shown = to_show(prices, today)
    close, year = shown["close"], shown.iloc[-CHART_DAYS:]
    latest = table.iloc[[-1]]
    return {"symbol": symbol, "name": SHARES.loc[symbol, "name"], "sector": SHARES.loc[symbol, "sector"],
            "price": close.iloc[-1], "day": change_over(close, 1), "week": change_over(close, 5),
            "month": change_over(close, 21), "year": change_over(close, CHART_DAYS),
            "low": year["low"].min(), "high": year["high"].max(), "swing": latest["swing_60d"].iloc[0],
            "chance": {hold: chance(MODEL["holds"][str(hold)], latest).iloc[0] for hold in HOLDS}}


def list_answer(symbols, when):
    """The shares most likely to jump on the next market day, and how the lists since training turned out."""
    parts = []
    for symbol in symbols:
        prices, table, _ = read_share(symbol, when)
        new = table[table.index >= MODEL["trained_up_to"]]          # days the model has never learnt from
        chances = {f"{question}_chance": chance(MODEL["day"][question], new) for question in DAY_QUESTIONS}
        parts.append(make_day_outcomes(prices).loc[new.index].assign(symbol=symbol, **chances))
    rows = pd.concat(parts).reset_index()
    listed = rows[rows.groupby("date")["jumped_chance"].rank(ascending=False, method="first") <= PICKS]

    latest = listed[listed["date"] == listed["date"].max()].sort_values("jumped_chance", ascending=False)
    answer = {"after": str(latest["date"].iloc[0].date()), "record": None, "shares": []}
    for _, row in latest.iterrows():
        today = read_share(row["symbol"], when)[2]
        answer["shares"].append({
            "symbol": row["symbol"], **{question: row[f"{question}_chance"] for question in DAY_QUESTIONS},
            "best_today": None if today is None else today["high"] / today["open"] - 1})
    finished, finished_list = rows.dropna(), listed.dropna()
    if len(finished):
        answer["record"] = {"days": finished["date"].nunique(), "listed": len(finished_list),
                            "listed_jumped": int(finished_list["jumped"].sum()), "any_share": finished["jumped"].mean()}
    return answer


@lru_cache(maxsize=2)
def read_gold(when):
    return (*gold.read_recent(), gold.read_daily(pd.Timestamp(when[:10]) - pd.DateOffset(years=6)))


@lru_cache(maxsize=2)
def read_token(when):
    return gold.read_token()


def gold_change(when):
    """The price now, and the reasons it changed since the last 5 pm price before today."""
    days, now, _ = read_gold(when)
    return now, gold.explain_move(days[days.index < now.name].iloc[-1], now)


def market_answer(symbols, when):
    """Everything on the front page and in the share list."""
    now, move = gold_change(when)
    return {"updated": when, "open": two_years(data.NIFTY, when)[1] is not None,
            "indexes": [index_answer(symbol, when) for symbol in INDEXES],
            "gold": {"price": now["price"], "change": move["change"], "day": move["change"] / move["price"],
                     "settled": now["price"], "token": read_token(when), "causes": {cause: move[cause] for cause in ("world", "rupee", "duty")}, "dollar": now["rupee"]},
            "shares": [quote_answer(symbol, when) for symbol in symbols], "list": list_answer(symbols, when)}


def forecast_answer(said):
    """The chance, and for each level of sureness the two ends of the range."""
    return {"chance": said["chance"], "middle": said["middle"], "ranges": {sure: [said[f"bad_{sure}"], said[f"good_{sure}"]] for sure in SURE}}


def trade_answer(hold, latest):
    """What the model says about one holding time."""
    numbers, swing = MODEL["holds"][str(hold)], latest["swing_60d"].iloc[0]
    targets = [dict(zip(("target", "chance", "missed"), (target, *reach_target(numbers, swing, target))))
               for target in TARGETS]
    sure = nearly_sure_target(numbers, swing)
    return {**forecast_answer(predict_trade(numbers, latest).iloc[0]), "targets": targets,
            "nearly_sure": {"target": sure, "missed": reach_target(numbers, swing, sure)[1]}}


def share_answer(symbol, when):
    """A year of prices for the chart, and what the model says for each holding time."""
    prices, table, today = read_share(symbol, when)
    shown = to_show(prices, today).iloc[-CHART_DAYS:]
    return {"symbol": symbol, "name": SHARES.loc[symbol, "name"],
            "last_close": data.as_quoted(prices)["close"].iloc[-1],
            "unfinished": today is not None, "dates": [str(day.date()) for day in shown.index],
            **{column: shown[column].round(2).tolist() for column in data.OHLC},
            "volume": shown["volume"].astype(int).tolist(),
            "usual_volume": int(prices["volume"].iloc[-20:].mean()),
            "holds": {hold: trade_answer(hold, table.iloc[[-1]]) for hold in HOLDS}}


def gold_answer(when):
    """Today's gold price, why it moved, its history and the forecast."""
    days, now, daily = read_gold(when)
    history = gold.add_price(daily.copy())
    history = history[history.index >= now.name - pd.DateOffset(years=5)]
    if history.index[-1] < now.name:
        history = pd.concat([history, now.to_frame().T])          # so that the chart ends at today's price
    features = gold.make_gold_features(daily).iloc[[-1]]

    moves = {"Today": gold_change(when)[1]}
    for label, back in {"1 week": pd.DateOffset(weeks=1), "1 month": pd.DateOffset(months=1),
                        "1 year": pd.DateOffset(years=1)}.items():
        past = days if now.name - back >= days.index[0] else history
        moves[label] = gold.explain_move(past[past.index <= now.name - back].iloc[-1], now)
    recent = days.iloc[-11:]
    return {"price": now["price"], "world": now["world"], "rupee": now["rupee"], "duty": now["duty"], "moves": moves,
            "days": [[str(day.date()), round(price)] for day, price in recent["price"].items()],
            "history": [[str(day.date()), round(price)] for day, price in history["price"].items()],
            "holds": {hold: forecast_answer(gold.forecast(GOLD["holds"][str(hold)], features).iloc[0]) for hold in HOLDS}}


# ---------- Web addresses ----------

def this_half_hour():
    now = datetime.now(data.IST)
    return now.replace(minute=now.minute // 30 * 30).isoformat(timespec="minutes")


def send(make_answer):
    try:
        return jsonify(make_answer())
    except NO_PRICES:
        app.logger.exception("Could not get prices")
        return jsonify(error="No prices right now"), 503


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.get("/api/setup.json")
def setup():
    return jsonify(setup_answer())


@app.get("/api/market.json")
def market():
    when = this_half_hour()

    def make_answer():
        read_market(when)
        with ThreadPoolExecutor(8) as workers:                      # all 80 shares, a few at a time
            list(workers.map(lambda symbol: read_share(symbol, when), SHARES.index))
        return market_answer(SHARES.index, when)
    return send(make_answer)


@app.get("/api/share/<symbol>.json")
def share(symbol):
    if symbol not in SHARES.index:
        return jsonify(error="Unknown share"), 404
    return send(lambda: share_answer(symbol, this_half_hour()))


@app.get("/api/gold.json")
def gold_prices():
    return send(lambda: gold_answer(this_half_hour()))


@app.get("/api/quant.json")
def quant_scores():
    """The scores, if  python quant_live.py  was run here, or else the ones from the live website."""
    answer = quant_live.answer()
    if answer:
        return jsonify(answer)
    reply = requests.get("https://madni-7.github.io/trade-predictor/api/quant.json", timeout=60)
    return Response(reply.content, reply.status_code, mimetype="application/json")


@app.get("/api/world/<path:name>")
def world_files(name):
    """The worldwide list, if  python world.py  was run here, or else the one from the live website."""
    if (data.ROOT / "world" / name).exists():
        return send_from_directory(data.ROOT / "world", name)
    reply = requests.get(f"https://madni-7.github.io/trade-predictor/api/world/{name}", timeout=60)
    return Response(reply.content, reply.status_code, mimetype="application/json")


if __name__ == "__main__":
    app.run(port=5000)
