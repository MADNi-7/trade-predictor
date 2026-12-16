"""Turns raw prices into what the model sees (features) and what it must predict (outcomes)."""
import pandas as pd

# How long a trade is held, in trading days.
HOLDS = {5: "1 week", 10: "2 weeks", 20: "1 month"}

# Cost of buying and then selling, as a share of the trade value:
#   government and exchange charges about 0.22%, flat demat fee about 0.03%,
#   and 0.10% for not getting exactly the quoted price.
TRADE_COST = 0.0035

# The daily list: a move of 2% or more from the opening price counts as a jump (or a drop).
JUMP = 0.02
DAY_QUESTIONS = ("jumped", "dropped", "ended_higher")
PICKS = 5                      # how many shares are on the list

# Selling early: gains, after costs, that the app gives a chance of reaching.
TARGETS = (0.01, 0.02, 0.05, 0.10)


def make_market_features(nifty, vix):
    """What the whole market is doing. The same values are used for every share."""
    close = nifty["close"]
    table = pd.DataFrame(index=nifty.index)
    for days in (1, 5, 20, 60, 250):
        table[f"market_move_{days}d"] = close.pct_change(days)
    table["market_vs_avg_200d"] = close / close.rolling(200).mean() - 1
    table["market_swing_20d"] = close.pct_change().rolling(20).std()
    fear = vix["close"].reindex(nifty.index, method="ffill")
    table["fear_index"] = fear
    table["fear_change_5d"] = fear.pct_change(5)
    return table


def make_features(prices, market):
    """One row per day, using only what was known when the market closed that day."""
    close, high, low, volume = (prices[c] for c in ("close", "high", "low", "volume"))
    daily_move = close.pct_change()
    table = pd.DataFrame(index=prices.index)

    # Which way has the price been moving?
    for days in (1, 5, 10, 20, 60, 120, 250):
        table[f"move_{days}d"] = close.pct_change(days)
    for days in (20, 50, 200):
        table[f"vs_avg_{days}d"] = close / close.rolling(days).mean() - 1
    table["vs_year_high"] = close / high.rolling(250).max() - 1
    table["vs_year_low"] = close / low.rolling(250).min() - 1
    gains = daily_move.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    losses = -daily_move.clip(upper=0).ewm(alpha=1 / 14, adjust=False).mean()
    table["rsi_14d"] = 100 * gains / (gains + losses)

    # How much does it swing from day to day?
    for days in (10, 20, 60):
        table[f"swing_{days}d"] = daily_move.rolling(days).std()
    table["day_range_14d"] = ((high - low) / close).rolling(14).mean()

    # Was trading busier than usual, and did the day end near its high or its low?
    table["volume_vs_usual"] = volume / volume.rolling(20).mean()
    table["close_in_day_range"] = ((close - low) / (high - low)).where(high > low, 0.5)

    # Market mood, and how the share compares with it.
    table = table.join(market.reindex(prices.index, method="ffill"))
    for days in (20, 60):
        table[f"beats_market_{days}d"] = table[f"move_{days}d"] - table[f"market_move_{days}d"]
    return table


def make_outcomes(prices, hold):
    """How a trade decided after each day's close turned out. 0.02 means +2%.

    Buy at the next day's opening price and sell at the close on the last holding day.
    """
    buy = prices["open"].shift(-1)
    result = prices["close"].shift(-hold) / buy - 1 - TRADE_COST
    highest = prices["high"][::-1].rolling(hold).max()[::-1].shift(-1)
    return pd.DataFrame({
        "result": result,                                          # after costs
        "profit": (result > 0).astype(float).where(result.notna()),
        "best": highest / buy - 1,                                 # highest point before selling, without costs
        "sell_date": pd.Series(prices.index, index=prices.index).shift(-hold),
    })


def make_day_outcomes(prices):
    """What each share did on the next market day, measured from that day's opening price."""
    start, high, low, end = (prices[c].shift(-1) for c in ("open", "high", "low", "close"))
    answers = pd.DataFrame({"jumped": high >= start * (1 + JUMP), "dropped": low <= start * (1 - JUMP),
                            "ended_higher": end > start}).astype(float)
    return answers.where(start.notna(), other=float("nan"))
