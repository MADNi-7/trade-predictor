"""Checks the quantitative system: it never sees the future, and the live portfolio does what was tested.

Run:  python -m unittest discover tests
"""
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent))
import quant
import quant_data
import quant_live
import train_quant
from data import IST


def made_up(days=700, seed=1, start="2021-01-01"):
    rng = np.random.default_rng(seed)
    close = 100 * np.exp(np.cumsum(rng.normal(0.0004, 0.02, days)))
    open_ = close * (1 + rng.normal(0, 0.005, days))
    return pd.DataFrame({"open": open_, "high": np.maximum(open_, close) * 1.01, "low": np.minimum(open_, close) * 0.99, "close": close,
                         "volume": rng.integers(1e5, 1e6, days).astype(float)}, index=pd.bdate_range(start, periods=days, name="date"))


class NoPeeking(unittest.TestCase):
    def test_signals_do_not_change_when_later_days_are_removed(self):
        share = made_up()
        for day in (300, 450, 699):
            pd.testing.assert_series_equal(quant.make_signals(share).iloc[day - 1], quant.make_signals(share[:day]).iloc[-1])

    def test_a_later_split_changes_nothing_before_it(self):
        share = made_up().rename_axis("date").reset_index()
        split = share.copy()
        split.loc[600:, ["open", "high", "low", "close"]] /= 5                  # one old share becomes five on day 600
        split.loc[600:, "volume"] *= 5
        calendar = pd.DatetimeIndex(share["date"])
        plain, after = (quant_data.one_share(table, calendar) for table in (share, split))
        pd.testing.assert_frame_equal(plain[list(quant.SIGNALS)].iloc[270:600], after[list(quant.SIGNALS)].iloc[270:600])
        pd.testing.assert_series_equal(plain["price"].iloc[:600], after["price"].iloc[:600])          # the price people really paid

    def test_a_split_is_not_a_loss(self):
        share = made_up()
        split = share.copy()
        split.iloc[600:, :4] /= 5
        rows = quant_data.one_share(split.reset_index(), share.index)
        self.assertLess(rows["week"].iloc[590:605].abs().max(), 0.25)
        self.assertLess(rows["best_day"].iloc[595:640].abs().max(), 0.10)

    def test_results_start_at_the_next_opening_price(self):
        share = made_up()
        rows = quant_data.one_share(share.reset_index(), share.index)
        self.assertAlmostEqual(rows["week"].iloc[300], share["open"].iloc[306] / share["open"].iloc[301] - 1)
        self.assertAlmostEqual(rows["month"].iloc[300], share["open"].iloc[322] / share["open"].iloc[301] - 1)

    def test_a_share_that_dies_is_followed_to_its_last_price(self):
        share = made_up()
        rows = quant_data.one_share(share[:500].reset_index(), share.index)
        self.assertAlmostEqual(rows["week"].iloc[497], share["close"].iloc[499] / share["open"].iloc[498] - 1)
        self.assertTrue(rows["gone"].iloc[500])
        self.assertFalse(rows["free"].iloc[499])

    def test_each_year_learns_only_from_finished_results(self):
        seen = []
        train_quant.MODELS["spy"] = lambda past, new: seen.append((past["date"].max(), new["date"].min())) or np.zeros(len(new))
        dates = pd.bdate_range("2018-01-01", "2021-12-31", freq="5B")
        train_quant.walk_forward(pd.DataFrame({"date": dates}), [2020, 2021], "spy")
        del train_quant.MODELS["spy"]
        for learnt, tested in seen:
            self.assertGreater((tested - learnt).days, 30)                        # a result takes one month to become known


class UnitedStates(unittest.TestCase):
    def test_prices_that_are_already_adjusted_stay_as_they_are(self):
        share = made_up()
        share.iloc[400:, :4] *= 0.5                                               # a real fall of half overnight, which happens there
        share["paid"] = share["close"] * 4                                        # four for one, some years later
        rows = quant_data.one_share(share.reset_index(), share.index)
        self.assertLess(rows["week"].iloc[397], -0.35)
        self.assertAlmostEqual(rows["price"].iloc[300], share["close"].iloc[300] * 4)

    def test_costs_are_lower(self):
        self.assertLess(quant.trade_cost(500, "us"), quant.trade_cost(500, "in"))

    def test_leaving_out_the_dead(self):
        dates = pd.bdate_range("2026-01-01", "2026-12-01", freq="5B")
        table = pd.concat([pd.DataFrame({"date": dates, "share": 1}), pd.DataFrame({"date": dates[:20], "share": 2})])
        self.assertEqual(set(train_quant.without_the_dead(table)["share"]), {1})


class Rules(unittest.TestCase):
    rules = {"shares": 3, "keep": 6, "every": 1, "market_rule": True, "from": 10}

    def test_a_held_share_stays_until_it_falls_far(self):
        scores = pd.Series(range(10, 0, -1), index=list("ABCDEFGHIJ"))
        self.assertEqual(quant.choose(scores, [], self.rules), ["A", "B", "C"])
        self.assertEqual(quant.choose(scores, ["F", "G"], self.rules), ["F", "A", "B"])               # F is sixth, G is seventh
        self.assertEqual(quant.choose(scores, [], self.rules, allowed={"C", "D", "E"}), ["C", "D", "E"])

    def test_places_go_from_weakest_to_strongest(self):
        table = pd.DataFrame({name: [1.0, 2.0, 3.0, np.nan] for name in quant.SIGNALS})
        ranks = quant.rank(table)
        self.assertTrue((ranks.iloc[0] < 0).all() and (ranks.iloc[1].abs() < 0.01).all() and (ranks.iloc[2] > 0).all() and (ranks.iloc[3] == 0).all())

    def test_quiet_shares_cost_more(self):
        self.assertAlmostEqual(quant.trade_cost(1000), 0.006)
        self.assertEqual(quant.trade_cost(0), quant.trade_cost(1000))
        self.assertLess(quant.trade_cost(1), 0.0021)


INDIA, US = quant_live.MARKETS["India"], quant_live.MARKETS["United States"]


class LiveDoesWhatWasTested(unittest.TestCase):
    def setUp(self):
        self.prices = {f"S{i}.NS": made_up(420, seed=i + 10) for i in range(30)}
        self.index = made_up(420, seed=99)
        self.index["close"] = np.linspace(100, 200, 420)                          # always above its average, so always invested
        self.numbers = {"weights": {name: (1.0 if name == "trend_half" else 0.0) for name in quant.SIGNALS}, "rules": {"shares": 5, "keep": 10, "every": 1, "market_rule": True, "from": 1000}}

    def live(self, first, last, late=False):
        days = self.index.index
        evening = lambda day: datetime(day.year, day.month, day.day, 18, 0, tzinfo=IST)
        book = quant_live.new_portfolio(days[first], evening(days[first]), INDIA)
        cut = lambda table, day: table[table.index <= day]
        quant_live.give_orders(book, quant_live.make_scores({name: cut(table, days[first]) for name, table in self.prices.items()}, days[first], self.numbers, INDIA), self.index, days[first], self.numbers["rules"], evening(days[first]) if not late else evening(days[first + 1]).replace(hour=12))
        # Scores inside walk() must be made from that day's prices only, so walk one day at a time, as GitHub does
        for i in range(first + 1, last + 1):
            quant_live.walk(book, {name: cut(table, days[i]) for name, table in self.prices.items()}, cut(self.index, days[i]), self.numbers, evening(days[i]), INDIA)
        return book

    def test_orders_saved_after_the_opening_wait_for_the_next_one(self):
        days = self.index.index
        self.assertEqual(self.live(280, 281, late=True)["held"], {})                 # saved at noon, so that morning's price was known
        self.assertEqual({share["since"] for share in self.live(280, 282, late=True)["held"].values()}, {str(days[282].date())})
        self.assertEqual({share["since"] for share in self.live(280, 282)["held"].values()}, {str(days[281].date())})

    def test_missed_days_are_not_traded_afterwards(self):
        days = self.index.index
        book = self.live(280, 284)
        before = set(book["held"])
        late = datetime(days[288].year, days[288].month, days[288].day, 18, 0, tzinfo=IST)
        cut = lambda table: table[table.index <= days[288]]
        quant_live.walk(book, {name: cut(table) for name, table in self.prices.items()}, cut(self.index), self.numbers, late, INDIA)
        self.assertEqual((set(book["held"]), book["days"], book["orders"]["after"]), (before, 8, str(days[285].date())))

    def test_the_live_portfolio_matches_the_test(self):
        first, last = 280, 400
        book, days = self.live(first, last), self.index.index
        parts = []
        for number, (name, table) in enumerate(self.prices.items()):
            parts.append(quant_data.one_share(table.reset_index(), days).iloc[first::5].assign(share=number).rename_axis("date").reset_index())
        rows = pd.concat(parts, ignore_index=True).dropna(subset=["week"])
        rows["busy_place"] = rows.groupby("date")["size"].rank(ascending=False).astype(int)
        scores = rows.groupby("date", group_keys=False)[list(quant.SIGNALS)].apply(quant.rank).pipe(lambda ranks: quant.score(self.numbers, ranks))
        index = pd.DataFrame({"market": self.index["close"]})
        values, _, held = train_quant.run_portfolio(train_quant.by_week(rows, rows["date"].unique()), scores, index, self.numbers["rules"])
        weeks = (last - first) // 5
        # The test counts from opening price to opening price, the live portfolio is valued at closing prices
        self.assertAlmostEqual(quant_live.value_of(book) / INDIA["start_money"], values.iloc[weeks - 1], delta=0.02)
        self.assertEqual(len(book["held"]), 5)

    def test_money_is_never_made_up(self):
        book = self.live(280, 330)
        self.assertGreaterEqual(book["cash"], -1)
        self.assertEqual(len(book["history"]), 50)
        self.assertLessEqual(max(row[3] for row in book["history"]), 5)

    def test_below_its_average_it_holds_cash(self):
        self.index["close"] = np.linspace(200, 100, 420)
        book = self.live(280, 300)
        self.assertEqual((book["held"], quant_live.value_of(book)), ({}, INDIA["start_money"]))

    def test_a_share_stuck_at_its_limit_cannot_be_bought(self):
        day = self.index.index[281]
        for table in self.prices.values():
            table.loc[day, ["open", "high", "low", "close"]] = table.loc[day, "close"]
        self.assertEqual(self.live(280, 281)["held"], {})


class FinishedDays(unittest.TestCase):
    def test_today_counts_only_after_the_close(self):
        table = made_up(10, start="2026-12-07")
        last = lambda hour, market=INDIA: quant_live.finished_days(table, datetime(2026, 12, 17, hour, 5, tzinfo=IST), market).index[-1].day
        self.assertEqual((last(11), last(16)), (16, 17))
        self.assertEqual((last(2, US), last(4, US)), (15, 16))                         # New York closes at 2:30 am in India, on the day before

    def test_american_orders_count_before_new_york_opens(self):
        day = pd.Timestamp("2026-12-17")
        saved = lambda hour: {"saved": datetime(2026, 12, 17, hour, 0, tzinfo=IST).isoformat()}
        self.assertTrue(quant_live.in_time(saved(9), day, US))
        self.assertTrue(quant_live.in_time(saved(19), day, US))
        self.assertFalse(quant_live.in_time(saved(21), day, US))                       # it opens at 8 pm in India

    def test_an_empty_newest_day_is_filled_from_the_quote(self):
        table = made_up(300, start="2025-10-01")
        last = table.index[-1]
        table.index = table.index.tz_localize(IST)
        table.iloc[-1] = np.nan
        when = datetime(last.year, last.month, last.day, 15, 29, tzinfo=IST)
        quote = {"regularMarketTime": when.timestamp(), "regularMarketOpen": 100, "regularMarketDayHigh": 103, "regularMarketDayLow": 99, "regularMarketPrice": 102, "regularMarketVolume": 5000}
        out = quant_live.tidy_prices(table, "X.NS", {"X.NS": quote}, when.replace(hour=18), INDIA, lambda: self.fail("the quote was enough"))
        self.assertEqual((out.index[-1], out["volume"].iloc[-1]), (last, 5000))


if __name__ == "__main__":
    unittest.main()
