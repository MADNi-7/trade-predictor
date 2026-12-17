"""The prediction formulas. Training (train.py) finds the numbers; the app only uses them."""
import numpy as np
import pandas as pd

from features import TRADE_COST
from ranges import say_ranges


def limit_extremes(values):
    """Stops one freak day from having too much say."""
    return np.clip(values, -4, 4)


def chance(numbers, rows):
    """Logistic regression: the chance of a "yes", from 0 to 1, for each row of features."""
    x = (rows[numbers["features"]].to_numpy() - np.array(numbers["mean"])) / np.array(numbers["scale"])
    score = limit_extremes(x) @ np.array(numbers["weights"]) + numbers["offset"]
    return pd.Series(1 / (1 + np.exp(-score)), index=rows.index)


def predict_trade(numbers, rows):
    """Chance of a profit, and the ranges of likely results, for each row of features."""
    return say_ranges(numbers["range"], rows["swing_60d"]).assign(chance=chance(numbers, rows))


def reach_target(numbers, swing, target):
    """If you sell as soon as you are up by `target` after costs: the chance of getting there
    before the holding time ends, and the average result when you do not."""
    table, height = numbers["targets"], (target + TRADE_COST) / swing
    reached = np.interp(height, table["height"], table["reached"])
    missed = np.interp(height, table["height"], table["missed"]) * swing - TRADE_COST
    return reached, missed


def nearly_sure_target(numbers, swing, sure=0.95):
    """The target that has a 95% chance of being reached. Below zero means costs eat it up."""
    table = numbers["targets"]
    return np.interp(sure, table["reached"][::-1], table["height"][::-1]) * swing - TRADE_COST
