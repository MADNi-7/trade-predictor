"""Checks for the mistakes that make stock predictors look better than they are.

Run from the project folder:  python -m unittest discover tests
"""
import importlib.util
import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent))
import data
import features
from model import predict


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
        self.assertEqual(result["sell_date"].iloc[100], share.index[105])

    def test_unfinished_trades_have_no_result(self):
        result = features.make_outcomes(made_up_prices(), hold=5)["result"]
        self.assertTrue(result.iloc[-5:].isna().all())
        self.assertTrue(result.iloc[:-5].notna().all())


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
        from train import fit
        rows = self.table[self.table["result_10"].notna()]
        x = rows[self.columns].to_numpy()
        original = make_pipeline(StandardScaler(), FunctionTransformer(limit_extremes), LogisticRegression(C=1e-4, max_iter=500))
        expected = original.fit(x, rows["result_10"] > 0).predict_proba(x)[:, 1]
        np.testing.assert_allclose(predict(fit(rows, self.columns, 10), rows)["chance"], expected)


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
