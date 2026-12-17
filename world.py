"""Every listed company in the world that Yahoo knows and that is worth more than 1 crore rupees.

Run:  python world.py        (about 10 minutes; saves world/world.json, and charts for the biggest companies)

The list comes from Yahoo's stock screener, 250 companies at a time. Big companies are listed in many places (Apple
also trades in Vienna, Buenos Aires and Bangkok), and the copies often show a wrong total value. So each company is
kept once, at home if it trades enough there, or else where it trades the most. Indian companies are always kept at
NSE, or at BSE if they are not on NSE.
"""
import json
import re
import shutil
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

from data import IST, OHLC, ROOT, repair_jumps, yahoo_prices

FOLDER = ROOT / "world"
CHARTS = {"world": 500, "India": 500}        # a one-year chart is kept for this many of the biggest companies
SMALLEST = 1.0                  # in crore rupees
FEWEST = 35_000                 # with fewer companies than this, Yahoo gave only a part, so the old list stays
CRORE = 10_000_000
PAGE, MOST_ROWS = 250, 10_000   # Yahoo gives 250 rows at a time, and never more than 10,000 for one question
QUIET_DAYS = 30                 # shares that have not traded for this long are left out

# For each country: its money, and its own exchanges with Yahoo's codes. Yahoo has no list for the other countries.
COUNTRIES = {
    "in": ("India", "INR", "NSI BSE"), "us": ("United States", "USD", "NYQ NMS NGM NCM ASE PCX BTS PNK OQB OQX OID"),
    "cn": ("China", "CNY", "SHH SHZ"), "jp": ("Japan", "JPY", "JPX FKA SAP"), "hk": ("Hong Kong", "HKD", "HKG"),
    "kr": ("South Korea", "KRW", "KSC KOE"), "tw": ("Taiwan", "TWD", "TAI TWO"),
    "gb": ("United Kingdom", "GBP", "LSE IOB AQS"), "ca": ("Canada", "CAD", "TOR VAN CNQ"),
    "de": ("Germany", "EUR", "GER"), "fr": ("France", "EUR", "PAR"), "ch": ("Switzerland", "CHF", "EBS"),
    "nl": ("Netherlands", "EUR", "AMS"), "it": ("Italy", "EUR", "MIL"), "es": ("Spain", "EUR", "MCE"),
    "se": ("Sweden", "SEK", "STO"), "no": ("Norway", "NOK", "OSL"), "dk": ("Denmark", "DKK", "CPH"),
    "fi": ("Finland", "EUR", "HEL"), "is": ("Iceland", "ISK", "ICE"), "be": ("Belgium", "EUR", "BRU"),
    "at": ("Austria", "EUR", "VIE"), "ie": ("Ireland", "EUR", "ISE"), "pt": ("Portugal", "EUR", "LIS"),
    "gr": ("Greece", "EUR", "ATH"), "pl": ("Poland", "PLN", "WSE"), "cz": ("Czechia", "CZK", "PRA"),
    "hu": ("Hungary", "HUF", "BUD"), "ro": ("Romania", "RON", "BVB"), "ee": ("Estonia", "EUR", "TAL"),
    "lv": ("Latvia", "EUR", "RIS"), "lt": ("Lithuania", "EUR", "LIT"), "tr": ("Turkey", "TRY", "IST"),
    "il": ("Israel", "ILS", "TLV"), "sa": ("Saudi Arabia", "SAR", "SAU"), "qa": ("Qatar", "QAR", "DOH"),
    "kw": ("Kuwait", "KWD", "KUW"), "au": ("Australia", "AUD", "ASX"), "nz": ("New Zealand", "NZD", "NZE"),
    "sg": ("Singapore", "SGD", "SES"), "my": ("Malaysia", "MYR", "KLS"), "th": ("Thailand", "THB", "SET"),
    "id": ("Indonesia", "IDR", "JKT"), "br": ("Brazil", "BRL", "SAO"), "mx": ("Mexico", "MXN", "MEX"),
    "ar": ("Argentina", "ARS", "BUE"), "cl": ("Chile", "CLP", "SGO"), "za": ("South Africa", "ZAR", "JNB"),
}
# The big US exchanges: New York, the three Nasdaq groups and NYSE American; not the street market
US_EXCHANGES = {"NYQ", "NMS", "NGM", "NCM", "ASE"}
# Bond funds, and companies that hold only cash until they buy another one. Their prices hardly move, so they are no real choice.
NO_COMPANY = re.compile(r"\b(funds?|muni\w*|municipal|acquisition (corp\w*|co\w*|inc|limited|holdings)|income trust|term trust|bdc|lending corp\w*|physical \w+|"
                        r"credit opportunities|strategic income|high income|dividend & income|preferred (&|and) income|opportunities trust)\b", re.IGNORECASE)
# Markets where many foreign companies have a copy of their share that hardly trades.
MANY_COPIES = {"ar", "at", "br", "ch", "cl", "cz", "de", "hu", "it", "mx", "pl", "ro", "th", "us"}
# Some markets quote prices in small coins, such as pence. The total value is always in the main money.
SMALL_COINS = {"GBp": ("GBP", 100), "ZAc": ("ZAR", 100), "ILA": ("ILS", 100), "KWF": ("KWD", 1000)}


class Yahoo:
    """A visit to Yahoo. The screener wants a cookie and a matching code, which any visitor gets."""

    def __init__(self):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"
        self.session.get("https://fc.yahoo.com", timeout=20)
        self.code = self.session.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=20).text

    def ask(self, method, address, params=None, **details):
        """One question. If Yahoo is busy or the connection breaks, it waits and asks again."""
        params = {"crumb": self.code, "formatted": "false", **(params or {})}
        for wait in (5, 20, 60, None):
            try:
                reply = self.session.request(method, f"https://query1.finance.yahoo.com/{address}", params=params, timeout=90, **details)
                reply.raise_for_status()
                return reply.json()
            except requests.RequestException:
                if wait is None:
                    raise
                time.sleep(wait)

    def rupees_for(self, currencies):
        """How many rupees one unit of each currency costs."""
        names = sorted({*currencies, "INR"} - {"USD"})
        quotes = self.ask("GET", "v7/finance/quote", params={"symbols": ",".join(f"{name}=X" for name in names)})
        # Yahoo answers with "KRW=X" or "USDKRW=X", as it pleases.
        per_dollar = {quote["symbol"][-5:-2]: quote["regularMarketPrice"] for quote in quotes["quoteResponse"]["result"]}
        return {"USD": per_dollar["INR"], **{name: per_dollar["INR"] / rate for name, rate in per_dollar.items()}}

    def listings(self, country, least=1, most=1e16):
        """Every listing on a country's own exchanges with a total value between these two, biggest first."""
        places = [{"operator": "eq", "operands": ["exchange", code]} for code in COUNTRIES[country][2].split()]
        query = {"operator": "AND", "operands": [{"operator": "eq", "operands": ["region", country]},
                                                 {"operator": "or", "operands": places},
                                                 {"operator": "btwn", "operands": ["intradaymarketcap", least, most]}]}
        found, total = [], 1
        while len(found) < total:
            page = self.ask("POST", "v1/finance/screener", json={
                "offset": len(found), "size": PAGE, "sortField": "intradaymarketcap", "sortType": "DESC",
                "quoteType": "EQUITY", "query": query, "userId": "", "userIdType": "guid"})["finance"]["result"][0]
            total = page["total"]
            if total > MOST_ROWS:                              # after 10,000 it repeats the same rows, so ask in two halves
                middle = (least * most) ** 0.5
                return self.listings(country, middle, most) + self.listings(country, least, middle)
            if not page["quotes"]:
                break
            found += page["quotes"]
            time.sleep(0.2)
        return found


def tidy(quote, country):
    """The few facts we keep about one listing, or None if it is not a share that trades."""
    price, value, name = quote.get("regularMarketPrice"), quote.get("marketCap"), quote.get("longName") or quote.get("shortName")
    if not (price and value and name and quote.get("currency")):
        return None
    if time.time() - quote.get("regularMarketTime", 0) > QUIET_DAYS * 86400:
        return None
    currency, coins = SMALL_COINS.get(quote["currency"], (quote["currency"], 1))
    day = (quote.get("regularMarketChangePercent") or 0) / 100
    volume = quote.get("averageDailyVolume3Month") or quote.get("regularMarketVolume") or 0        # a new share has no average yet
    clock = datetime.fromtimestamp(quote["regularMarketTime"], timezone(timedelta(milliseconds=quote.get("gmtOffSetMilliseconds", 0))))
    return {"symbol": quote["symbol"], "name": re.sub(r"\s+", " ", name).strip(), "country": country, "currency": currency,
            "price": price / coins, "coins": coins, "value": value,
            "day": day if -0.75 < day < 1.5 else None,          # beyond that, Yahoo has mixed up old and new shares
            "traded": volume * price / coins,                   # in a usual day
            "reports_in": quote.get("financialCurrency"), "exchange": quote.get("exchange"), "clock": clock,
            "last_day": [quote.get(f"regularMarket{part}") for part in ("Open", "DayHigh", "DayLow", "Price", "Volume")]}


def is_ordinary(exchange, name):
    """True for an ordinary share on a big US exchange."""
    return exchange in US_EXCHANGES and not NO_COMPANY.search(name)


def plain(name):
    """A name without the differences that do not matter, so that "Nestlé Group Ltd." and "Nestle Group Limited" match."""
    name = unicodedata.normalize("NFKD", name.lower()).encode("ascii", "ignore").decode()
    name = re.sub(r"\b(limited|incorporated|corporation|company)\b", lambda word: {"l": "ltd", "i": "inc"}.get(word[0][0], "co"), name)
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\bcorp\b", "co", name))


def at_home(row):
    """A company is at home where it reports its results in the local money."""
    return row["reports_in"] == COUNTRIES[row["country"]][1]


def is_copy(row):
    """True for what looks like a foreign company's extra listing. Those often show a wrong total value."""
    foreign_desk = row["symbol"].endswith(".IL") or (row["country"] == "gb" and row["symbol"][0] == "0")       # in London
    hardly_trades = row["country"] in MANY_COPIES and row["traded"] < row["value"] * 1e-4
    return not at_home(row) and (foreign_desk or hardly_trades)


def one_per_company(rows):
    """Keeps each company once, judged by its full name and the money it reports in."""
    by_name = {}
    for row in rows:
        by_name.setdefault(plain(row["name"]) or row["symbol"], []).append(row)

    def how_good(row):
        # Many foreign companies report in dollars and trade a lot in New York, so dollars do not prove a home in the US.
        home = at_home(row) and row["country"] != "us" and row["traded"] >= busiest * 0.05
        return (row["symbol"].endswith(".NS"), row["symbol"].endswith(".BO"), home,
                row["traded"] * (1 if row["country"] == "us" else 3), row["value"])

    kept = []
    for same_name in by_name.values():
        # GRP Limited in India reports in rupees and GRP Limited in Singapore in dollars, so they are two companies.
        monies = {row["reports_in"] for row in same_name} - {None} or {None}
        for money in monies:
            listings = [row for row in same_name if row["reports_in"] == money or (row["reports_in"] is None and len(monies) == 1)]
            busiest = max(row["traded"] for row in listings)
            kept.append(max(listings, key=how_good))
    return kept


def believable(row, least=1e-6):
    """A giant that hardly trades is a mistake in the data, not a giant. Values are in crore rupees by now."""
    return row["value"] < 100_000 or row["traded"] > row["value"] * least


def only_listed_here(copies, companies):
    """The "copies" that are companies of their own after all, because nothing like them is listed elsewhere."""
    alike = {}
    for row in companies:
        alike.setdefault(plain(row["name"])[:8], []).append(row)

    def known(row):
        name = plain(row["name"])
        return any(name == plain(other["name"]) or 0.5 < row["value"] / other["value"] < 2 for other in alike.get(name[:8], []))
    # What is left over in Brazil is receipts for foreign shares, and funds with wrong values.
    return [row for row in one_per_company(copies) if row["country"] != "br" and believable(row, 1e-5) and not known(row)]


def choose(rows, rupees):
    """From all listings to one line for each company worth enough, biggest first."""
    for row in rows:
        row["value"] *= rupees[row["currency"]] / CRORE
        row["traded"] *= rupees[row["currency"]] / CRORE
    companies = one_per_company([row for row in rows if not is_copy(row) and believable(row)])
    companies += only_listed_here([row for row in rows if is_copy(row)], companies)
    # NSE and BSE sometimes write the name differently, but the symbol and the value are the same.
    at_nse = {row["symbol"][:-3]: row["value"] for row in companies if row["symbol"].endswith(".NS")}
    return sorted((row for row in companies if row["value"] >= SMALLEST and not (
        row["symbol"].endswith(".BO") and 0.9 < row["value"] / at_nse.get(row["symbol"][:-3], 1e99) < 1.1)), key=lambda row: -row["value"])


def collect():
    yahoo, rows = Yahoo(), []
    for country, (name, *_) in COUNTRIES.items():
        found = {row["symbol"]: row for quote in yahoo.listings(country) if (row := tidy(quote, country))}
        print(f"{name}: {len(found):,}", flush=True)
        rows += found.values()
    rupees = yahoo.rupees_for({row["currency"] for row in rows})
    companies = choose(rows, rupees)
    print(f"{len(rows):,} listings, {len(companies):,} companies worth more than {SMALLEST:g} crore rupees")
    return companies, rupees


def mend(prices, indian):
    """Undoes splits and merges of shares that Yahoo missed. Also returns how many old shares became one new share."""
    if indian:
        return repair_jumps(prices), 1
    jumps = prices["open"] / prices["close"].shift()
    jumps = jumps[jumps > 3]                                   # no big company opens at three times yesterday's price
    for day, times in jumps.items():
        prices.loc[prices.index < day, OHLC] *= times
    return prices, float(jumps.prod())


def save_chart(row, folder):
    """Saves a year of daily prices for one company. Returns True if there are enough of them for a chart."""
    for wait in (3, 15, 0):
        try:
            prices = yahoo_prices(row["symbol"], range="1y", interval="1d")[[*OHLC, "volume"]]
            break
        except (requests.RequestException, KeyError, TypeError, IndexError, ValueError):
            time.sleep(wait)
    else:
        return False
    prices.index = prices.index.tz_convert(row["clock"].tzinfo).strftime("%Y-%m-%d")
    prices = prices[(prices > 0).all(axis=1) & ~prices.index.duplicated(keep="last")].copy()
    today = str(row["clock"].date())
    if len(prices) and today > prices.index[-1] and all(row["last_day"]):
        prices.loc[today] = row["last_day"]                    # Yahoo often leaves out the newest day here, but not in the list
    if len(prices) < 5:
        return False
    prices["high"], prices["low"] = prices[OHLC].max(axis=1), prices[OHLC].min(axis=1)       # a few of Yahoo's are too narrow
    prices, merged = mend(prices, row["country"] == "in")
    row["value"] /= merged                                     # Yahoo still counted the old shares
    (folder / f"{row['symbol']}.json").write_text(json.dumps({
        "dates": list(prices.index), **{column: [float(f"{price / row['coins']:.6g}") for price in prices[column]] for column in OHLC},
        "volume": prices["volume"].astype(int).tolist()}), encoding="utf-8")
    return True


def main():
    """Makes everything in a new folder first, so a failure halfway never harms the old one."""
    companies, rupees = collect()
    if len(companies) < FEWEST:
        raise ValueError(f"only {len(companies):,} companies came")
    fresh = FOLDER.with_name("world.new")
    shutil.rmtree(fresh, ignore_errors=True)
    (fresh / "charts").mkdir(parents=True)

    indian = [row for row in companies if row["country"] == "in"]
    biggest = {row["symbol"]: row for row in companies[:CHARTS["world"]] + indian[:CHARTS["India"]]}
    with ThreadPoolExecutor(4) as workers:
        drawn = list(workers.map(lambda row: save_chart(row, fresh / "charts"), biggest.values()))
    charts = [symbol for symbol, done in zip(biggest, drawn) if done]
    companies.sort(key=lambda row: -row["value"])
    print(f"{len(charts)} charts of {len(biggest)}")

    listed = [[row["symbol"], row["name"], row["country"], float(f"{row['price']:.6g}"), row["currency"], row["day"] and round(row["day"], 4),
               round(row["value"], 1 if row["value"] < 100 else None), row["coins"]] for row in companies]
    busy = sorted(companies, key=lambda row: -row["traded"])                      # for quant_live.py
    busy_in = [row["symbol"] for row in busy if row["symbol"].endswith(".NS")]
    busy_us = [row["symbol"] for row in busy if row["country"] == "us" and is_ordinary(row["exchange"], row["name"])]
    (fresh / "world.json").write_text(json.dumps({
        "updated": datetime.now(IST).isoformat(timespec="minutes"), "countries": {code: name for code, (name, *_) in COUNTRIES.items()},
        "rupees": {name: float(f"{rate:.6g}") for name, rate in rupees.items()}, "charts": charts, "companies": listed, "busy_in": busy_in[:1300], "busy_us": busy_us[:1300],
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    shutil.rmtree(FOLDER, ignore_errors=True)
    fresh.rename(FOLDER)


if __name__ == "__main__":
    main()
