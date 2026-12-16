"""Checks the worldwide list: every company once, nothing lost, values in the right money.

Run:  python -m unittest discover tests
"""
import sys
import time
import unittest
from pathlib import Path

import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).parent.parent))
import world

RUPEES = {"INR": 1, "USD": 90, "EUR": 100, "GBP": 120, "SGD": 70, "CLP": 0.1, "TRY": 2, "DKK": 13, "BRL": 17}


def quote(symbol, name, price=100, shares=1e9, currency="USD", reports=None, volume=5e6, **more):
    """What Yahoo says about a company worth 100 billion in its own money, unless told otherwise."""
    return {"symbol": symbol, "longName": name, "regularMarketPrice": price, "marketCap": price * shares, "currency": currency,
            "financialCurrency": reports or currency, "averageDailyVolume3Month": volume, "regularMarketTime": time.time() - 3600,
            "regularMarketChangePercent": 1.5, **more}


def choose(*listings):
    """The symbols that are kept from these (country, quote) pairs."""
    return [row["symbol"] for row in world.choose([world.tidy(quote, country) for country, quote in listings], RUPEES)]


class OneListing(unittest.TestCase):
    def test_pence_become_pounds(self):
        row = world.tidy({**quote("SHEL.L", "Shell plc", price=3500, currency="GBp", reports="USD"), "marketCap": 2e11}, "gb")
        self.assertEqual((row["price"], row["currency"], row["coins"], row["value"]), (35, "GBP", 100, 2e11))

    def test_shares_that_do_not_trade_are_left_out(self):
        self.assertIsNone(world.tidy(quote("OLD", "Old Inc.", regularMarketTime=time.time() - 60 * 86400), "us"))
        self.assertIsNone(world.tidy({**quote("JPM-PC", "JPMorgan Chase & Co."), "marketCap": None}, "us"))

    def test_an_impossible_change_is_not_shown(self):
        self.assertIsNone(world.tidy(quote("SPLIT.NS", "Split Ltd", regularMarketChangePercent=900), "in")["day"])
        self.assertEqual(world.tidy(quote("A", "A"), "us")["day"], 0.015)


class EachCompanyOnce(unittest.TestCase):
    def test_copies_in_other_countries_are_dropped(self):
        apple = [("us", quote("AAPL", "Apple Inc.")), ("at", quote("AAPL.VI", "Apple Inc.", currency="EUR", reports="USD", volume=100)),
                 ("ar", quote("AAPL.BA", "Apple Inc.", price=9000, currency="USD", volume=100))]
        self.assertEqual(choose(*apple), ["AAPL"])

    def test_copies_with_another_name_are_dropped(self):
        home = ("dk", quote("NOVO-B.CO", "Novo Nordisk A/S", price=690, shares=1e8, currency="DKK"))
        self.assertEqual(choose(home, ("us", quote("NONOF", "Novo Nordisk AS Class B", shares=1e8, reports="DKK", volume=100))), ["NOVO-B.CO"])
        self.assertEqual(choose(home, ("br", quote("N1VO34.SA", "NORDISK DRN", shares=1e8, currency="BRL", reports="DKK", volume=1))), ["NOVO-B.CO"])

    def test_home_is_preferred_to_new_york(self):
        self.assertEqual(choose(("us", quote("NVO", "Novo Nordisk A/S", reports="DKK", volume=40e6)),
                                ("dk", quote("NOVO-B.CO", "Novo Nordisk A/S", price=690, currency="DKK"))), ["NOVO-B.CO"])

    def test_indian_companies_are_kept_at_nse(self):
        self.assertEqual(choose(("us", quote("INFY", "Infosys Limited", volume=9e6)),
                                ("in", quote("INFY.NS", "Infosys Limited", currency="INR", reports="USD", volume=8e6)),
                                ("in", quote("INFY.BO", "Infosys Limited", currency="INR", reports="USD", volume=1e5))), ["INFY.NS"])

    def test_nse_and_bse_may_write_the_name_differently(self):
        self.assertEqual(choose(("in", quote("ESDS.NS", "ESDS SOFTWARE SOLUTION L", currency="INR")),
                                ("in", quote("ESDS.BO", "ESDS Software Solution Limited", price=101, currency="INR"))), ["ESDS.NS"])

    def test_one_name_can_be_two_companies(self):
        self.assertEqual(choose(("in", quote("GRPLTD.NS", "GRP Limited", currency="INR")), ("sg", quote("BLU.SI", "GRP Limited", currency="SGD"))),
                         ["BLU.SI", "GRPLTD.NS"])


class NothingLost(unittest.TestCase):
    def test_a_quiet_company_at_home_stays(self):
        # Many companies in Chile report in dollars. This one hardly trades, but it is listed nowhere else.
        self.assertEqual(choose(("cl", quote("ANTARCHILE.SN", "AntarChile S.A.", price=10_000, shares=5e8, currency="CLP", reports="USD", volume=10))), ["ANTARCHILE.SN"])

    def test_a_company_whose_own_country_is_missing_stays(self):
        self.assertEqual(choose(("us", quote("BPHLY", "Bank of the Philippine Islands", shares=5e7, reports="PHP", volume=200))), ["BPHLY"])

    def test_only_companies_worth_enough(self):
        self.assertEqual(choose(("in", quote("BIG.NS", "Big Ltd", shares=100_001, currency="INR")), ("in", quote("SMALL.NS", "Small Ltd", shares=99_999, currency="INR"))), ["BIG.NS"])

    def test_a_giant_that_nobody_trades_is_a_mistake(self):
        self.assertEqual(choose(("tr", quote("ISBTR.IS", "Is Bankasi", shares=1e14, currency="TRY", volume=1000))), [])

    def test_a_giant_on_its_first_day_stays(self):
        self.assertEqual(choose(("in", quote("NEW.NS", "New Giant Ltd", shares=2e10, currency="INR", volume=None, regularMarketVolume=4e7))), ["NEW.NS"])

    def test_a_question_is_asked_again_in_full(self):
        asked, yahoo = [], world.Yahoo.__new__(world.Yahoo)

        class Session:
            def request(self, method, address, params, **details):
                asked.append(dict(params))
                if len(asked) == 1:
                    raise requests.ConnectionError("no connection")
                reply = requests.Response()
                reply.status_code, reply._content = (429, b"busy") if len(asked) == 2 else (200, b'{"fine": 1}')
                return reply
        yahoo.session, yahoo.code = Session(), "code"
        pause, world.time.sleep = world.time.sleep, lambda seconds: None
        try:
            self.assertEqual(yahoo.ask("GET", "v7/finance/quote", params={"symbols": "INR=X"}), {"fine": 1})
        finally:
            world.time.sleep = pause
        self.assertEqual([one["symbols"] for one in asked], ["INR=X"] * 3)

    def test_long_lists_are_asked_for_in_parts(self):
        # Yahoo never shows more than 10,000 rows for one question, and then repeats the last ones without a word.
        values = [1.001 ** i for i in range(25_000)]
        yahoo = world.Yahoo.__new__(world.Yahoo)

        def ask(method, address, json):
            least, most = json["query"]["operands"][2]["operands"][1:]
            fitting = [value for value in reversed(values) if least <= value <= most]
            start = min(json["offset"], 9_750)
            return {"finance": {"result": [{"total": len(fitting), "quotes": fitting[start:start + json["size"]]}]}}
        yahoo.ask = ask
        pause, world.time.sleep = world.time.sleep, lambda seconds: None
        try:
            self.assertEqual(set(yahoo.listings("us")), set(values))
        finally:
            world.time.sleep = pause


class Charts(unittest.TestCase):
    def test_a_missed_share_merge_is_repaired(self):
        prices = pd.DataFrame({"open": [0.30, 0.30, 12.0], "high": [0.33, 0.32, 12.5], "low": [0.28, 0.27, 11.0], "close": [0.31, 0.30, 12.1]}, index=["2026-10-30", "2026-11-02", "2026-11-03"])
        mended, merged = world.mend(prices, indian=False)
        self.assertAlmostEqual(merged, 40)
        self.assertAlmostEqual(mended["close"].iloc[1], 12)

    def test_a_real_jump_stays(self):
        prices = pd.DataFrame({"open": [64.0, 116.0], "high": [65.0, 177.0], "low": [62.0, 114.0], "close": [63.0, 174.0]}, index=["2026-08-18", "2026-08-19"])
        mended, merged = world.mend(prices, indian=False)
        self.assertEqual((merged, mended["close"].iloc[0]), (1, 63))


if __name__ == "__main__":
    unittest.main()
