"""Checks for the mistakes that make stock predictors look better than they are.

Run from the project folder:  python -m unittest discover tests
"""
import importlib.util
import sys
import unittest
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent))
import data
import features
import gold
from model import chance, nearly_sure_target, reach_target


def made_up_prices(days=400, seed=1):
    rng = np.random.default_rng(seed)
    close = 100 * np.exp(np.cumsum(rng.normal(0, 0.015, days)))
    open_ = close * (1 + rng.normal(0, 0.004, days))
    return pd.DataFrame({"open": open_, "high": np.maximum(open_, close) * 1.005,
                         "low": np.minimum(open_, close) * 0.995, "close": close,
                         "volume": rng.integers(1e5, 1e6, days).astype(float)},
                        index=pd.bdate_range("2020-01-01", periods=days, name="date"))


class NoPeekingAtTheFuture(unittest.TestCase):
    def test_features_do_not_change_when_later_days_are_removed(self):
        share, nifty, vix = made_up_prices(), made_up_prices(seed=2), made_up_prices(seed=3)
        for day in (300, 350, 398):
            full = features.make_features(share, features.make_market_features(nifty, vix))
            cut = features.make_features(share[:day], features.make_market_features(nifty[:day], vix[:day]))
            pd.testing.assert_series_equal(full.iloc[day - 1], cut.iloc[-1])


class TradeResult(unittest.TestCase):
    def test_buys_at_next_open_and_sells_at_last_close_after_costs(self):
        share = made_up_prices()
        result = features.make_outcomes(share, hold=5)
        expected = share["close"].iloc[105] / share["open"].iloc[101] - 1 - features.TRADE_COST
        self.assertAlmostEqual(result["result"].iloc[100], expected)
        self.assertEqual(result["profit"].iloc[100], float(expected > 0))
        self.assertEqual(result["sell_date"].iloc[100], share.index[105])

    def test_unfinished_trades_have_no_result(self):
        result = features.make_outcomes(made_up_prices(), hold=5)["result"]
        self.assertTrue(result.iloc[-5:].isna().all())
        self.assertTrue(result.iloc[:-5].notna().all())


class Targets(unittest.TestCase):
    def test_best_price_is_the_highest_point_between_buying_and_selling(self):
        share = made_up_prices()
        best = features.make_outcomes(share, hold=5)["best"].iloc[100]
        self.assertAlmostEqual(best, share["high"].iloc[101:106].max() / share["open"].iloc[101] - 1)

    def test_higher_targets_are_harder_to_reach(self):
        numbers = {"targets": {"height": [0.1, 1, 5], "reached": [0.99, 0.6, 0.1], "missed": [-4, -2, -1]}}
        chances = [reach_target(numbers, 0.015, target)[0] for target in (0.005, 0.01, 0.02, 0.05)]
        self.assertEqual(chances, sorted(chances, reverse=True))
        sure = nearly_sure_target(numbers, 0.015)
        self.assertAlmostEqual(reach_target(numbers, 0.015, sure)[0], 0.95)


class DailyList(unittest.TestCase):
    def test_jumps_and_drops_are_measured_from_the_next_opening_price(self):
        days = pd.bdate_range("2026-01-01", periods=3, name="date")
        share = pd.DataFrame({"open": [100, 100, 100], "high": [101, 102, 101], "low": [99, 99, 97.9],
                              "close": [100, 100.5, 98], "volume": 1e6}, index=days)
        answers = features.make_day_outcomes(share)
        self.assertEqual(answers.iloc[0].to_dict(), {"jumped": 1, "dropped": 0, "ended_higher": 1})
        self.assertEqual(answers.iloc[1].to_dict(), {"jumped": 0, "dropped": 1, "ended_higher": 0})
        self.assertTrue(answers.iloc[2].isna().all())                  # that day has not happened yet


class Gold(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(5)
        self.table = pd.DataFrame({"world": 2000 * np.exp(np.cumsum(rng.normal(0, 0.01, 400))),
                                   "rupee": 85 * np.exp(np.cumsum(rng.normal(0, 0.003, 400)))},
                                  index=pd.bdate_range("2025-01-01", periods=400, name="date"))

    def test_ten_grams_cost_the_world_price_in_rupees_plus_duty(self):
        row = gold.add_price(pd.DataFrame({"world": [3110.34768], "rupee": [90.0]}, index=pd.DatetimeIndex(["2026-06-01"])))
        self.assertAlmostEqual(row["price"].iloc[0], 100 * 10 * 90 * 1.15)

    def test_duty_changes_on_the_right_day(self):
        days = pd.DatetimeIndex(["2024-07-23", "2024-07-24", "2026-05-12", "2026-05-13"])
        self.assertEqual(list(gold.duty_on(days)), [0.15, 0.06, 0.06, 0.15])

    def test_the_three_causes_add_up_to_the_whole_change(self):
        prices = gold.add_price(self.table.copy())
        move = gold.explain_move(prices.iloc[100], prices.iloc[-1])
        self.assertAlmostEqual(move["world"] + move["rupee"] + move["duty"], move["change"])
        self.assertNotEqual(move["duty"], 0)                              # a duty change lies between these days

    def test_features_do_not_change_when_later_days_are_removed(self):
        for day in (300, 399):
            pd.testing.assert_series_equal(gold.make_gold_features(self.table).iloc[day - 1],
                                           gold.make_gold_features(self.table[:day]).iloc[-1])


@unittest.skipUnless(importlib.util.find_spec("sklearn"), "scikit-learn is only needed for training")
class Training(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        market = features.make_market_features(made_up_prices(1200, 2), made_up_prices(1200, 3))
        share = made_up_prices(1200)
        cls.columns = list(features.make_features(share, market).columns)
        cls.table = (features.make_features(share, market).join(features.make_outcomes(share, 10).add_suffix("_10"))
                     .dropna(subset=cls.columns).reset_index())

    def test_learns_only_from_trades_finished_before_the_test_year(self):
        from train import split
        past, year = split(self.table, 10, 2023)
        self.assertLess(past["sell_date_10"].max(), pd.Timestamp(2023, 1, 1))
        self.assertGreaterEqual(year["date"].min(), pd.Timestamp(2023, 1, 1))
        self.assertLess(year["date"].max(), pd.Timestamp(2024, 1, 1))
        self.assertGreater(min(len(past), len(year)), 200)

    def test_saved_numbers_give_the_same_chances_as_scikit_learn(self):
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import FunctionTransformer, StandardScaler
        from model import limit_extremes
        from train import fit_chance
        rows = self.table[self.table["result_10"].notna()]
        x = rows[self.columns].to_numpy()
        original = make_pipeline(StandardScaler(), FunctionTransformer(limit_extremes), LogisticRegression(C=1e-4, max_iter=500))
        expected = original.fit(x, rows["profit_10"]).predict_proba(x)[:, 1]
        np.testing.assert_allclose(chance(fit_chance(rows, self.columns, "profit_10", 1e-4), rows), expected)


class TodaysPrices(unittest.TestCase):
    """The model must never see a half-finished day."""

    def setUp(self):
        self.prices = made_up_prices(30)                  # the last day is 11 February 2020

    def test_an_unfinished_day_is_kept_apart_while_the_market_is_open(self):
        finished, today = data.split_off_today(self.prices, datetime(2020, 2, 11, 11, 41, tzinfo=data.IST))
        self.assertEqual(finished.index[-1], pd.Timestamp("2020-02-10"))
        self.assertEqual(today["close"], self.prices["close"].iloc[-1])

    def test_the_day_counts_once_the_market_has_closed(self):
        for clock in (datetime(2020, 2, 11, 16, 11, tzinfo=data.IST), datetime(2020, 2, 12, 7, 47, tzinfo=data.IST)):
            finished, today = data.split_off_today(self.prices, clock)
            self.assertEqual(finished.index[-1], pd.Timestamp("2020-02-11"))
            self.assertIsNone(today)


class PriceRepair(unittest.TestCase):
    def test_bonus_share_jump_is_removed(self):
        share = made_up_prices()
        broken = share.copy()
        broken.iloc[:200, :4] *= 1.5                      # 1 bonus share for every 2 held, not adjusted
        fixed = data.repair_jumps(broken)
        moves = fixed["close"].pct_change().iloc[1:]
        self.assertLess(moves.abs().max(), 0.10)
        self.assertAlmostEqual(moves.iloc[100], share["close"].pct_change().iloc[101])

    def test_a_real_crash_is_left_alone(self):
        share = made_up_prices()
        share.iloc[200:, :4] *= 0.81                      # a 19% overnight fall is within NSE limits
        pd.testing.assert_frame_equal(data.repair_jumps(share), share)


if __name__ == "__main__":
    unittest.main()
