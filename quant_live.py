"""Runs the tested system forward, one market day at a time: new scores, and a portfolio of pretend money.

publish.py calls refresh() on every update. After a market day has finished it saves, in the record folder:

    scores/2026-12-17.json     every score of that day, saved before anyone can know what the shares will do next
    portfolio.json             the portfolio: what it holds, what it was worth each day, and its orders for the next day

The United States have the same files in record/us. GitHub keeps that folder on the branch called "record", where the date
of every change can be seen by anyone.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time as clock_time
from zoneinfo import ZoneInfo

import pandas as pd
import requests

import data
import world
from data import OHLC, ROOT
from quant import HISTORY, LEAST_PRICE, LEAST_SWING, UNIVERSE, WEEK, choose, make_signals, place, rank, score, trade_cost

RECORD = ROOT / "record"
# `closed` is half an hour after the market closes, when the last prices have settled
MARKETS = {
    "India": {"code": "in", "model": "quant", "folder": RECORD, "index": "^CRSLDX", "busy": "busy_in", "start_money": 1_000_000,
              "zone": ZoneInfo("Asia/Kolkata"), "opens": clock_time(9, 15), "closed": clock_time(16, 0)},
    "United States": {"code": "us", "model": "quant_us", "folder": RECORD / "us", "index": "^GSPC", "busy": "busy_us", "start_money": 10_000,
                      "zone": ZoneInfo("America/New_York"), "opens": clock_time(9, 30), "closed": clock_time(16, 30)},
}
ASK = 1300                               # some more than the universe, because the busiest are known only after reading prices
NO_PRICES = (requests.RequestException, KeyError, TypeError, IndexError, ValueError)


def read_json(file, otherwise=None):
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else otherwise


def finished_days(prices, now, market):
    """Only days that are over."""
    now = now.astimezone(market["zone"])
    today = pd.Timestamp(now.date())
    return prices[prices.index < today] if now.time() < market["closed"] else prices[prices.index <= today]


def tidy_prices(prices, ticker, quotes, now, market, read_hourly):
    """Daily prices with the dates of that market, days that Yahoo left empty filled in, and Indian splits repaired."""
    prices.index = prices.index.tz_convert(market["zone"]).normalize().tz_localize(None)
    prices = prices[~prices.index.duplicated(keep="last")][[*OHLC, "volume"]]
    quote = quotes.get(ticker)
    if quote and all(quote.get(name) for name in ("regularMarketTime", "regularMarketOpen", "regularMarketDayHigh", "regularMarketDayLow", "regularMarketPrice")):
        day = pd.Timestamp(datetime.fromtimestamp(quote["regularMarketTime"], market["zone"]).date())
        if day not in prices.index or prices.loc[day, OHLC].isna().any():
            prices.loc[day] = [quote["regularMarketOpen"], quote["regularMarketDayHigh"], quote["regularMarketDayLow"], quote["regularMarketPrice"], quote.get("regularMarketVolume") or 0]
    prices = data.fill_recent_gaps(finished_days(prices.sort_index(), now, market).copy(), read_hourly)
    prices = prices[(prices[OHLC] > 0).all(axis=1)]
    if ticker.startswith("^"):
        return prices
    prices = prices[prices["volume"] > 0]
    return data.repair_jumps(prices) if market["code"] == "in" else prices


def read_prices(tickers, now, market):
    """Two years of finished days for each ticker. Those that Yahoo cannot answer are left out."""
    yahoo, quotes = world.Yahoo(), {}
    for start in range(0, len(tickers), 150):
        reply = yahoo.ask("GET", "v7/finance/quote", params={"symbols": ",".join(tickers[start:start + 150])})
        quotes.update({quote["symbol"]: quote for quote in reply["quoteResponse"]["result"]})

    def one(ticker):
        for wait in (3, 12, None):
            try:
                return ticker, tidy_prices(data.yahoo_prices(ticker, range="2y", interval="1d"), ticker, quotes, now, market,
                                           lambda: data.yahoo_prices(ticker, range="5d", interval="60m").tz_convert(market["zone"]))
            except NO_PRICES:
                if wait is None:
                    return ticker, None
                world.time.sleep(wait)
    with ThreadPoolExecutor(6) as workers:
        return {ticker: prices for ticker, prices in workers.map(one, tickers) if prices is not None and len(prices)}


def make_scores(prices, day, numbers, market):
    """Scores for every share that traded on this day, strongest first."""
    rows = {}
    for ticker, table in prices.items():
        if table.index[-1] == day and len(table) >= HISTORY and table["close"].iloc[-1] >= LEAST_PRICE:
            rows[ticker] = make_signals(table).iloc[-1]
    table = pd.DataFrame(rows).T
    table = table[table["trend_year"].notna() & (table["swing"] >= LEAST_SWING[market["code"]])]
    table = table.assign(busy_place=table["size"].rank(ascending=False).astype(int)).query("busy_place <= @UNIVERSE")
    ranks = rank(table)
    return pd.DataFrame({"score": score(numbers, ranks), "busy_place": table["busy_place"], "usual_move": table["swing"]}).join(ranks).sort_values("score", ascending=False)


# ---------- The portfolio ----------
def new_portfolio(day, now, market):
    return {"started": str(now.astimezone(market["zone"]).date()), "last_day": str(day.date()), "days": 0, "cash": market["start_money"], "held": {}, "orders": None, "history": [], "trades": []}


def value_of(book):
    return book["cash"] + sum(share["value"] for share in book["held"].values())


def buy_and_sell(book, prices, day, rules, market):
    """Carries out yesterday's orders at today's opening prices. What did not trade, or was stuck at its limit, waits."""
    wanted, place_of = book["orders"]["wanted"], book["orders"]["busy_place"]

    def free(ticker):
        table = prices.get(ticker)
        return table is not None and day in table.index and table.loc[day, "high"] > table.loc[day, "low"]
    total, part = value_of(book), 1 / rules["shares"]
    for ticker in [ticker for ticker in book["held"] if ticker not in wanted and free(ticker)]:
        share = book["held"].pop(ticker)
        paid = share["value"] * (1 - trade_cost(place_of.get(ticker, 0), market["code"]))
        book["cash"] += paid
        book["trades"].append({"symbol": ticker, "bought": share["since"], "sold": str(day.date()), "result": round(paid / share["paid"] - 1, 4)})
    for ticker in [ticker for ticker in wanted if ticker in book["held"] and free(ticker)]:
        share = book["held"][ticker]                             # back to its normal size, but only if it has drifted far
        change = total * part - share["value"]
        if abs(change) >= 0.5 * total * part:
            change = min(change, book["cash"])
            share["paid"] *= 1 + change / share["value"]
            share["value"] += change - abs(change) * trade_cost(place_of.get(ticker, 0), market["code"])
            book["cash"] -= change
    for ticker in [ticker for ticker in wanted if ticker not in book["held"] and free(ticker)]:
        if len(book["held"]) >= rules["shares"]:
            break
        cost = trade_cost(place_of.get(ticker, 0), market["code"])
        amount = min(total * part, book["cash"])
        if amount < total * part * 0.2:
            break
        book["cash"] -= amount
        book["held"][ticker] = {"since": str(day.date()), "paid": amount, "value": amount * (1 - cost)}


def in_time(orders, day, market):
    """Orders count only if they were saved before this day's opening price was known."""
    return datetime.fromisoformat(orders["saved"]) < datetime.combine(day.date(), market["opens"], market["zone"])


def walk(book, prices, index, numbers, now, market):
    """Brings the portfolio forward day by day, up to the last finished market day."""
    rules, after = numbers["rules"], pd.Timestamp(book["last_day"])
    for day in index.index[index.index > after]:
        for ticker, share in book["held"].items():               # from the last close to today's opening price
            table = prices.get(ticker)
            if table is not None and day in table.index:
                before = table.loc[table.index < day, "close"]
                if len(before):
                    share["value"] *= table.loc[day, "open"] / before.iloc[-1]
        if book["orders"] and in_time(book["orders"], day, market):
            buy_and_sell(book, prices, day, rules, market)
            book["orders"] = None
        for ticker, share in book["held"].items():               # and on to its closing price
            table = prices.get(ticker)
            if table is not None and day in table.index:
                share["value"] *= table.loc[day, "close"] / table.loc[day, "open"]
        book["days"] += 1
        book["last_day"] = str(day.date())
        book["history"].append([str(day.date()), round(value_of(book)), round(float(index.loc[day, "close"]), 2), len(book["held"])])
        if book["days"] % (WEEK * rules["every"]) == 0:
            up_to = {ticker: table[table.index <= day] for ticker, table in prices.items()}
            give_orders(book, make_scores(up_to, day, numbers, market), index, day, rules, now)
    return book


def give_orders(book, scores, index, day, rules, now):
    """Decides after the close what to hold from the next opening price on."""
    close = index.loc[index.index <= day, "close"]
    calm = close.iloc[-1] > close.iloc[-200:].mean()
    wanted = choose(scores[scores["busy_place"] <= rules["from"]]["score"], list(book["held"]), rules) if calm or not rules["market_rule"] else []
    book["calm"] = bool(calm)
    book["orders"] = {"after": str(day.date()), "saved": now.isoformat(timespec="minutes"), "wanted": wanted, "busy_place": {ticker: int(scores["busy_place"].get(ticker, 0)) for ticker in {*wanted, *book["held"]}}}


# ---------- Once for each market day ----------
def refresh(market, now=None):
    """Adds the last finished market day to the record, if it is not there yet. Returns True if something is new."""
    now, folder = now or datetime.now(MARKETS["India"]["zone"]), market["folder"]
    numbers = read_json(ROOT / "models" / f"{market['model']}.json")
    if not numbers:
        return False
    index = read_prices([market["index"]], now, market)[market["index"]]
    day, book = index.index[-1], read_json(folder / "portfolio.json")
    if book and pd.Timestamp(book["last_day"]) >= day:
        return False
    busy = read_json(world.FOLDER / "world.json")[market["busy"]][:ASK]
    tickers = sorted({*busy, *(book["held"] if book else {})})
    prices = read_prices(tickers, now, market)
    up_to_date = sum(table.index[-1] == day for table in prices.values())
    if up_to_date < 0.8 * len(tickers):
        raise ValueError(f"Yahoo has {day.date()} for only {up_to_date} of {len(tickers)} shares")
    scores = make_scores(prices, day, numbers, market)

    if not book:
        book = new_portfolio(day, now, market)
        give_orders(book, scores, index, day, numbers["rules"], now)
    else:
        walk(book, prices, index, numbers, now, market)
    places, saved = place(scores["score"]), now.isoformat(timespec="minutes")
    (folder / "scores").mkdir(parents=True, exist_ok=True)
    (folder / "scores" / f"{day.date()}.json").write_text(json.dumps({"day": str(day.date()), "saved": saved, "places": places.to_dict()}, separators=(",", ":")), encoding="utf-8")
    (folder / "portfolio.json").write_text(json.dumps(book, indent=1), encoding="utf-8")
    newest = {"day": str(day.date()), "saved": saved, "calm": bool(index["close"].iloc[-1] > index["close"].iloc[-200:].mean()),
              "shares": [[ticker, int(places[ticker]), int(row["busy_place"]), round(float(row["usual_move"]), 4), *(round(float(row[name]) + 0.5, 2) for name in numbers["weights"])] for ticker, row in scores.iterrows()]}
    (folder / "newest.json").write_text(json.dumps(newest, separators=(",", ":")), encoding="utf-8")
    print(f"Quant {market['code']}: {len(scores)} scores for {day.date()}, portfolio {value_of(book):,.0f} in {len(book['held'])} shares")
    return True


def answer(market):
    """What the Quant page shows for one market."""
    numbers, book, newest = (read_json(file) for file in (ROOT / "models" / f"{market['model']}.json", market["folder"] / "portfolio.json", market["folder"] / "newest.json"))
    if not (numbers and book and newest):
        return None
    return {"trained_up_to": numbers["trained_up_to"], "weights": numbers["weights"], "rules": numbers["rules"], "report": numbers["report"], "newest": newest,
            "portfolio": {**{name: book[name] for name in ("started", "last_day", "days", "cash", "held", "history", "calm")}, "start_money": market["start_money"],
                          "orders": book["orders"] and {"after": book["orders"]["after"], "saved": book["orders"]["saved"], "wanted": book["orders"]["wanted"]}, "trades": book["trades"][-60:], "sold": len(book["trades"]), "won": sum(trade["result"] > 0 for trade in book["trades"])}}


if __name__ == "__main__":
    for name, one in MARKETS.items():
        print(name, "new" if refresh(one) else "nothing new")
