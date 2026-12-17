"""The price ranges: between which two prices should a result end, and how often was that really so?

This is counting, not a model. A range is measured in the share's own usual daily move.
"""
import pandas as pd

SURE = (80, 90, 95)              # how many of 100 results should end inside the range

# Jumpy shares tend to calm down and calm ones to wake up, so the usual daily move should not count fully.
# 0.7 was the best of six values for shares on the practice years 2015 to 2020, and as good as the best for gold.
SOFTEN = 0.7


def yardstick(swing):
    return swing ** SOFTEN


def fit_ranges(results, swing):
    """From past results: the middle one, and both ends of each range, measured in yardsticks."""
    places = {"middle": 0.5}
    for sure in SURE:
        places[f"bad_{sure}"], places[f"good_{sure}"] = (100 - sure) / 200, (100 + sure) / 200
    steps = results / yardstick(swing)
    return {name: float(steps.quantile(place)) for name, place in places.items()}


def say_ranges(numbers, swing):
    """The same for the usual daily moves of today. -0.05 means 5% less."""
    return pd.DataFrame({name: steps * yardstick(swing) for name, steps in numbers.items()})


def check_ranges(said, results, swing, dates, shares=None):
    """How often results really ended inside each range, for all and for each share. `said` must come from years before these results."""
    calmness, months = pd.qcut(swing, 3, labels=["calm", "normal", "jumpy"]), dates.dt.to_period("M")
    answer = {}
    for sure in SURE:
        bad, good = said[f"bad_{sure}"], said[f"good_{sure}"]
        inside = results.between(bad, good)
        by_month = inside.groupby(months).mean()
        answer[sure] = {"inside": inside.mean(), "below": (results < bad).mean(),
                        **inside.groupby(calmness, observed=True).mean().to_dict(),
                        "worst_month": str(by_month.idxmin()), "inside_worst_month": by_month.min(),
                        "usual_bad": bad.median(), "usual_good": good.median()}
        if shares is not None:
            answer[sure]["by_share"] = inside.groupby(shares).mean().round(3).to_dict()
    return answer
