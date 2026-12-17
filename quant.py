"""The quantitative system: signals from past prices, one score for each share, and rules that turn scores into a portfolio.

Testing (train_quant.py) and the live website (publish.py) both use this file, so what was tested is what runs.
A score never says what one share will do. It says which shares did better than the others more often than not.
"""
import numpy as np
import pandas as pd

YEAR, MONTH, WEEK = 252, 21, 5          # in market days
UNIVERSE = 1000                         # the shares that trade the most, judged only by the past
HISTORY = YEAR + 10                     # days of prices a share needs before it gets a score
LEAST_PRICE = 5.0                       # rupees or dollars; cheaper shares jump by whole percents with every tick
# In the US a share that hardly moves is waiting for an agreed takeover, or holds only cash. It would look wonderfully calm.
LEAST_SWING = {"in": 0.0, "us": 0.004}

# What each signal looks at. The order is also the order on the website.
SIGNALS = {
    "trend_year": "Rise over the past year, without the last month",
    "trend_half": "Rise over the past half year, without the last month",
    "last_month": "Rise in the last month",
    "last_week": "Rise in the last week",
    "near_high": "How close it is to its highest price in a year",
    "vs_average": "Price compared with its 200-day average",
    "steady": "How steadily it moved, without big jumps",
    "swing": "How much it moves from day to day",
    "best_day": "Its biggest one-day jump in the last month",
    "busier": "Trading now compared with its usual trading",
    "size": "How much money trades in it every day",
}


def make_signals(prices):
    """One row for each day of one share, from prices known when the market closed that day."""
    close, high = prices["close"], prices["high"]
    moves = close.pct_change()
    money = close * prices["volume"]
    usual = money.rolling(120, min_periods=100).median()
    path = moves.abs().rolling(YEAR - MONTH).sum()
    year = close.shift(MONTH) / close.shift(YEAR) - 1
    return pd.DataFrame({
        "trend_year": year,
        "trend_half": close.shift(MONTH) / close.shift(YEAR // 2) - 1,
        "last_month": close / close.shift(MONTH) - 1,
        "last_week": close / close.shift(WEEK) - 1,
        "near_high": close / high.rolling(YEAR).max(),
        "vs_average": close / close.rolling(200).mean() - 1,
        "steady": year / path.shift(MONTH).clip(lower=0.05),
        "swing": moves.rolling(60).std(),
        "best_day": moves.rolling(MONTH).max(),
        "busier": money.rolling(20).mean() / money.rolling(120, min_periods=100).mean(),
        "size": usual,
    }, index=prices.index)


def rank(table):
    """Each signal as a place between -0.5 (lowest of all shares that day) and 0.5 (highest). Unknown is the middle."""
    places = table[list(SIGNALS)].rank(pct=True)
    return (places - 0.5 / places.count().clip(lower=1) - 0.5).fillna(0.0)


def score(numbers, ranks):
    """One number for each share. Only the order matters."""
    return pd.Series(ranks[list(SIGNALS)].to_numpy() @ np.array([numbers["weights"][name] for name in SIGNALS]), index=ranks.index)


def place(scores):
    """100 for the strongest share, 1 for the weakest."""
    return (scores.rank(pct=True) * 100).clip(lower=1).round().astype(int)


# The cost of one purchase or sale: charges, and not getting the exact price. First for the busiest share, then for number
# 1,000, because the prices of buyers and sellers are further apart in quiet shares. The US has no tax on each trade.
COSTS = {"in": (0.002, 0.006), "us": (0.0005, 0.002)}


def trade_cost(busy_place, market="in"):
    least, most = COSTS[market]
    return least + (most - least) * min(1.0, busy_place / UNIVERSE if busy_place > 0 else 1.0)


def choose(scores, held, rules, allowed=None):
    """The shares to hold next.

    A share that is already held stays until it falls out of the top `keep` places, because every change costs money.
    Free places go to the strongest shares that can be bought.
    """
    order = scores.sort_values(ascending=False, kind="stable").index
    strong = set(order[: rules["keep"]])
    staying = [name for name in held if name in strong]
    new = [name for name in order if name not in staying and (allowed is None or name in allowed)]
    return staying + new[: max(0, rules["shares"] - len(staying))]
