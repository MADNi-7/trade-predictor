"""The prediction formula. Training (train.py) finds the numbers; the app only uses them."""
import numpy as np
import pandas as pd


def limit_extremes(values):
    """Stops one freak day from having too much say."""
    return np.clip(values, -4, 4)


def predict(numbers, rows):
    """Chance of a profit, and the likely range of results, for each row of features."""
    x = (rows[numbers["features"]].to_numpy() - np.array(numbers["mean"])) / np.array(numbers["scale"])
    score = limit_extremes(x) @ np.array(numbers["weights"]) + numbers["offset"]
    out = pd.DataFrame({"chance": 1 / (1 + np.exp(-score))}, index=rows.index)
    # The range is measured in the share's own daily swing, so a calm share gets
    # a narrow range and a jumpy one gets a wide range.
    for name, swings in numbers["range"].items():
        out[name] = swings * rows["swing_60d"]
    return out
