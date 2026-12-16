"""The prediction formulas. Training (train.py) finds the numbers; the app only uses them."""
import numpy as np
import pandas as pd

from features import TRADE_COST


def limit_extremes(values):
    """Stops one freak day from having too much say."""
    return np.clip(values, -4, 4)


def chance(numbers, rows):
    """Logistic regression: the chance of a "yes", from 0 to 1, for each row of features."""
    x = (rows[numbers["features"]].to_numpy() - np.array(numbers["mean"])) / np.array(numbers["scale"])
    score = limit_extremes(x) @ np.array(numbers["weights"]) + numbers["offset"]
    return pd.Series(1 / (1 + np.exp(-score)), index=rows.index)


def predict_trade(numbers, rows):
    """Chance of a profit, and the likely range of results, for each row of features.

    The range is measured in the share's own daily swing, so a calm share gets a
    narrow range and a jumpy one gets a wide range.
    """
    out = pd.DataFrame({"chance": chance(numbers, rows)})
    for name, swings in numbers["range"].items():
        out[name] = swings * rows["swing_60d"]
    return out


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
