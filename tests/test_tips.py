"""Checks the counting behind the Tips page with trades that can be followed by hand.

Run:  python -m unittest discover tests
"""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent))
import tips_data


def one_trade(opens, high, low, close, days, target, stop, way=1):
    """One trade from 100 rupees with a usual move of 2%, so one step is 2 rupees. Returns (target first, stop first, result)."""
    full = lambda row: np.array([row + [row[-1]] * (60 - len(row))], dtype=float)
    out = tips_data.follow(np.array([100.0]), np.array([0.02]), full(opens), full(high), full(low), full(close), way)
    return tuple(out[tips_data.DAYS.index(days), tips_data.TARGETS.index(target), tips_data.STOPS.index(stop)][:3].round(6))


class OneTrade(unittest.TestCase):
    def test_target_on_the_second_day(self):
        trade = ([100, 101], [101, 104.5], [99, 100], [101, 103])
        self.assertEqual(one_trade(*trade, 3, 2, 1), (1, 0, 2))
        self.assertEqual(one_trade(*trade, 1, 2, 1), (0, 0, 0.5))                  # after one day only the closing price counts

    def test_a_fall_overnight_costs_more_than_the_stop_loss(self):
        self.assertEqual(one_trade([100, 97], [101, 98], [99, 96], [100, 97], 3, 2, 1), (0, 1, -1.5))

    def test_a_jump_overnight_gives_more_than_the_target(self):
        self.assertEqual(one_trade([100, 106], [101, 107], [99, 105], [100, 106], 3, 2, 1), (1, 0, 3))

    def test_both_on_one_day_counts_as_a_loss(self):
        self.assertEqual(one_trade([100], [105], [97], [101], 1, 2, 1), (0, 1, -1))

    def test_selling_first_is_the_mirror(self):
        self.assertEqual(one_trade([100, 99], [101, 100], [98.5, 95], [99, 96], 3, 2, 1, way=-1), (1, 0, 2))

    def test_without_a_stop_loss_a_fall_goes_on(self):
        self.assertEqual(one_trade([100, 70], [100, 70], [60, 50], [70, 50], 3, 2, 1000), (0, 0, -25))


if __name__ == "__main__":
    unittest.main()
