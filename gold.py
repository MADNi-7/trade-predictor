"""Gold: what it costs in India, why the price moved, and where it may go.

India imports nearly all its gold, so the price here follows three things:
the world price in dollars, how many rupees a dollar costs, and import duty.
Against the official IBJA closing rate this came within 0.65% on average
(28 days checked, November and December 2026).
"""
import numpy as np
import pandas as pd

import data
from model import chance

WORLD, RUPEE = "GC=F", "INR=X"         # dollars per ounce in New York, and rupees per dollar
TOKEN = "PAXG-USD"                     # backed by real gold and traded all day; moves the price on the page between updates
GRAMS_PER_OUNCE = 31.1034768

# Import duty on gold, by the day it started. Add a line here when the government changes it.
DUTY = {"2021-02-01": 0.1075, "2022-07-01": 0.15, "2024-07-24": 0.06, "2026-05-13": 0.15}


def duty_on(days):
    """The import duty on each day. Days before 2021 get the first rate, which only the chart's far left would use."""
    steps = pd.Series(DUTY.values(), index=pd.to_datetime(list(DUTY)))
    return steps.reindex(steps.index.union(days)).ffill().bfill().reindex(days)


def add_price(table):
    """Rupees for 10 grams of 24 carat gold, without GST or making charges."""
    table["duty"] = duty_on(table.index)
    table["price"] = table["world"] / GRAMS_PER_OUNCE * 10 * table["rupee"] * (1 + table["duty"])
    return table


def read_daily(start):
    """World gold and the rupee at the end of each New York trading day. Used for the long chart and the forecast."""
    world, rupee = (data._ask_yahoo(s, period1=int(start.timestamp()), period2=int(pd.Timestamp.now().timestamp()),
                                    interval="1d")["close"].dropna() for s in (WORLD, RUPEE))
    for series in (world, rupee):
        series.index = series.index.normalize().tz_localize(None)
    world, rupee = (s[~s.index.duplicated(keep="last")] for s in (world, rupee))
    usual = rupee.rolling(5, center=True, min_periods=1).median()
    rupee = rupee.where((rupee / usual - 1).abs() < 0.04, usual)           # Yahoo has a few impossible days
    table = pd.DataFrame({"world": world, "rupee": rupee.reindex(world.index, method="ffill")}).dropna()
    table.index.name = "date"
    # Today's row is unfinished until New York closes at 5 pm there.
    new_york = pd.Timestamp.now(tz="America/New_York")
    last_finished = new_york.normalize() - pd.Timedelta(days=0 if new_york.hour >= 18 else 1)
    return table[table.index <= last_finished.tz_localize(None)]


def read_recent():
    """The price now, and at 5 pm India time on each weekday of the last three months."""
    hourly = [data._ask_yahoo(s, range="3mo", interval="60m")["close"].dropna() for s in (WORLD, RUPEE)]
    newest = min(series.index[-1] for series in hourly)
    weekdays = pd.bdate_range(hourly[0].index[0].date() + pd.Timedelta(days=1), newest.date(), tz=data.IST)
    moments = [day + pd.Timedelta(hours=17) for day in weekdays if day + pd.Timedelta(hours=17) <= newest]
    rows = [[series[:moment].iloc[-1] for series in hourly] for moment in moments]
    days = pd.DataFrame(rows, columns=["world", "rupee"], index=pd.DatetimeIndex([m.date() for m in moments], name="date"))
    now = pd.DataFrame([[series.iloc[-1] for series in hourly]], columns=["world", "rupee"],
                       index=pd.DatetimeIndex([newest.date()], name="date"))
    return add_price(days), add_price(now).iloc[0]


def read_token():
    """The token's price at the time of this update, to compare live prices with."""
    return data._ask_yahoo(TOKEN, range="1d", interval="5m")["close"].dropna().iloc[-1]


def explain_move(before, now):
    """Splits a change in the rupee price into its three causes. The parts add up to the whole change."""
    change = now["price"] - before["price"]
    whole = np.log(now["price"] / before["price"])
    size = change / whole if abs(whole) > 1e-9 else now["price"]
    causes = {"world": now["world"] / before["world"], "rupee": now["rupee"] / before["rupee"],
              "duty": (1 + now["duty"]) / (1 + before["duty"])}
    return {"from": str(before.name.date()), "price": before["price"], "change": change,
            **{name: size * np.log(ratio) for name, ratio in causes.items()}}


def make_gold_features(table):
    """What the forecast looks at. Duty is left out, because prices cannot tell us what a government will decide."""
    price, rupee = table["world"] * table["rupee"], table["rupee"]
    daily_move = price.pct_change()
    out = pd.DataFrame(index=table.index)
    for days in (1, 5, 20, 60, 250):
        out[f"move_{days}d"] = price.pct_change(days)
    for days in (50, 200):
        out[f"vs_avg_{days}d"] = price / price.rolling(days).mean() - 1
    for days in (20, 60):
        out[f"swing_{days}d"] = daily_move.rolling(days).std()
    gains = daily_move.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    losses = -daily_move.clip(upper=0).ewm(alpha=1 / 14, adjust=False).mean()
    out["rsi_14d"] = 100 * gains / (gains + losses)
    for days in (5, 20, 60):
        out[f"rupee_move_{days}d"] = rupee.pct_change(days)
    return out


def make_gold_outcomes(table, hold):
    """How much the price changed over the next `hold` market days, and whether it went up."""
    price = table["world"] * table["rupee"]
    change = price.shift(-hold) / price - 1
    return pd.DataFrame({"change": change, "went_up": (change > 0).astype(float).where(change.notna()),
                         "end_date": pd.Series(table.index, index=table.index).shift(-hold)})


def forecast(numbers, features):
    """Chance that gold is higher at the end, and the range that 8 in 10 changes should stay inside."""
    out = pd.DataFrame({"chance": chance(numbers, features)})
    for name, swings in numbers["range"].items():
        out[name] = swings * features["swing_60d"]
    return out
