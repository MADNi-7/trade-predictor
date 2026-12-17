# Bhaav (भाव)

Bhaav means price. This app shows the price of gold and of about 44,000 companies: every one Yahoo lists anywhere in the
world that is worth more than ₹1 crore. For gold and for 80 large Indian companies it also explains what moved them, and
gives the honest chance of a profit or a loss. It is an MCA final year project, for learning and not for advice.

**Live website:** https://madni-7.github.io/trade-predictor/

## What you can do

- **Today:** see the whole market in one picture, the biggest rises and falls, and the shares most likely to jump next.
- **Shares:** search, sort and star 80 companies. Each has a candlestick chart and answers "what if I buy it?":
  the chance of a profit, how much you could gain or lose, and the chance of reaching a target.
- **Whole world** (on the Shares page): search any company in 48 countries, and sort by size or by today's change. The
  500 biggest in the world and the 500 biggest in India have a chart. There are no forecasts here, because the model was
  tested only on Indian shares.
- **Tips (Tip ka sach):** paste a share tip from WhatsApp or Telegram, in English, Hindi or both. Bhaav reads it and shows how
  often such trades really reached the target before the stop loss, names the warning signs, and writes a reply for the
  group. You can also save tips and see how many from each sender came true.
- **Quant:** a score from 1 to 100 for the 1,000 busiest Indian shares, new after every market day, with the reasons. A
  portfolio of pretend money follows the scores, and every list is saved before its result is known.
- **Gold:** today's price for 24, 22 and 18 carat, why it went up or down, and where it may go. It can also tell you
  what your own gold is worth.
- **Practice:** buy and sell with pretend money and follow the real result. Saved only in your browser.
- **Record:** how often the forecasts were right on years they had never seen.

Prices move by themselves while a page is open. There is a light theme, pink like the pages of a business newspaper, and
a dark one. On a phone you can add Bhaav to the home screen, and it opens with the last prices even without internet.

## Run it on your PC

```powershell
pip install -r requirements.txt
python app.py
```

Then open http://localhost:5000. The first start takes about half a minute, because it gets the prices of all 80 shares.

## How good are the forecasts?

Tested on 2021 to 2026. To predict each year, the model learnt only from what had finished before that year began.

**Shares: a trade after costs of 0.35%**

| Held for | Right about profit or loss | Always giving the usual answer | Results inside the 80% range |
|---|---|---|---|
| 1 week | 53.0% | 52.8% | 80.4% |
| 2 weeks | 51.0% | 50.3% | 80.1% |
| 1 month | 50.7% | 53.3% | 80.2% |

**Shares: selling early, at a target (held for up to 1 month)**

| Sell when you are up | Model said | Really happened | Average trade |
|---|---|---|---|
| 1% | 86.2% | 85.9% | -0.18% |
| 2% | 76.7% | 76.4% | -0.01% |
| 5% | 51.5% | 51.5% | +0.44% |
| 10% | 24.8% | 23.5% | +0.84% |

**The daily list of five shares (1,469 days)**

| On the next day, the share | On the list | Any share |
|---|---|---|
| went up 2% or more at some point | 37.0% | 18.8% |
| fell 2% or more at some point | 41.8% | 20.4% |
| ended higher than it opened | 43.2% | 46.4% |

**Gold: will it be higher?**

| After | Forecast right | Always saying "up" | Inside the 80% range |
|---|---|---|---|
| 1 week | 56.3% | 56.3% | 80.0% |
| 2 weeks | 56.9% | 56.7% | 80.0% |
| 1 month | 61.0% | 60.9% | 79.6% |

What this means:

- **Nobody can promise a profit.** For shares, profit or loss is close to a coin flip. For gold, the forecast does no
  better than always saying "up".
- **The ranges and target chances can be trusted.** They matched what really happened to within about 2 points. The
  range is a little too narrow for calm shares (about 75% stayed inside) and too wide for jumpy ones (about 85%).
- **The daily list finds jumpy shares, not safe ones.** They are twice as likely as others to jump, and also to fall.
- **Short trades lose to costs.** The average 1-week trade lost 0.10%, while the average 1-month trade made 1.12%.
- **Fancier models did not help.** Boosted trees and deep learning (GRU) were compared on 2015 to 2020 and did no better
  for profit or loss, so the app uses a simple model that is easy to check.

### Why it does not promise a 95% chance of profit

A 95% chance is possible only by selling at a tiny gain: from 2015 to 2026, a share held for up to 1 month reached +0.1%
after costs 95.1% of the time. But the trades that missed lost 9.1% on average, so the average trade still lost 0.35%.
Winning often is not the same as making money.

## Tip ka sach: how true are share tips?

"BUY TATA STEEL, target 175, stop loss 158, 100% SURE SHOT, 5 days." In history, about 10 of 100 such trades reached the
target first, and about 55 hit the stop loss first.

- **The chances are counted, not guessed.** `tips_data.py` follows 1,005,589 trades in the 1,000 busiest NSE shares since 2006,
  for 14 distances of the target, 14 of the stop loss and 6 lengths of time, for buying and for selling first. Distances are
  measured in the share's own usual daily move. Companies that later failed are included. If both prices were reached on one
  day, it counts as a loss, because the order is not known.
- **They were checked.** Counted only up to 2020 and compared with 2021 to 2026, they were usually 2.1 points off and never
  more than 6.6:

| Said | 5% | 15% | 25% | 35% | 46% | 55% | 65% | 75% | 84% | 92% |
|---|---|---|---|---|---|---|---|---|---|---|
| Happened | 4% | 12% | 23% | 33% | 45% | 54% | 64% | 74% | 84% | 92% |

- **It reads real messages:** Hindi and English mixed, several targets, "double in 3 months", Hindi digits, "209 ka 240 jayega".
  `static/js/tips.js` does this in the browser, so the message is never sent anywhere.
- **It knows what it cannot judge:** options and futures, and shares outside the busiest 1,000. It says so instead of guessing.
- In December 2026 we found other tools that check the sender or the wording of a tip, but none that measures how often the
  target is reached before the stop loss. There may be one that we did not find.

## The quantitative system

It works the way quantitative trading firms do, but slowly: eleven signals from past prices, one score, fixed rules, and
tests on years it has not seen. Such firms hold a trade for minutes. This one looks once a day and holds for weeks.

**The data.** `nse.py` collects the exchange's own file for every market day since 2005, so the tests include the 726
companies that no longer trade, such as DHFL and Jet Airways. Using only today's companies would make any system look
better than it is.

**The choice.** On 2010 to 2020, four models (equal weights, linear, boosted trees, a neural network) and 48 sets of rules
were compared. The linear model was as good as the others, so it was chosen, with 40 shares, weekly changes, and cash while
the NIFTY 500 is below its 200-day average. Then everything was fixed.

**The exam, 2021 to 2026, after costs of 0.2% to 0.6% for each purchase and sale:**

| | Growth per year | Worst fall | Usual swing in a year |
|---|---|---|---|
| This system | 13.6% | -13.6% | 12% |
| NIFTY 500 | 13.2% | -18.5% | 14% |
| NIFTY 50 | 10.9% | -14.7% | 13% |

What this means:

- **It did not clearly beat the market.** The small lead over the NIFTY 500 could be luck: random portfolios with the same
  rules did worse only 65% of the time. What it did better was fall less.
- **The order is real but weak.** The strongest tenth of shares beat the middle share 56% of the time, the weakest tenth 42%.
- **It is best at finding shares to avoid.** The weakest tenth did 1.4% worse than the average share in a month.
- **Small shares boomed.** Holding all 1,000 shares in equal parts grew 20.6% a year before costs, with a worst fall of 26%.
- Fancier models were a little better in the exam (link between score and result 0.083 and 0.081, against 0.077). The
  choice had already been made, so it stays.

**The United States.** The same rules were taken there without any change, with prices from Yahoo (`us.py`). It did not work:

| 2021 to 2026, after costs | Growth per year | Worst fall |
|---|---|---|
| This system in the US | 5.3% | -17.8% |
| S&P 500 | 10.5% | -25.2% |

On the practice years 2010 to 2020 the order was close to guessing there (the strongest tenth beat the middle share 49.9% of
the time). So there are no scores for US shares. Yahoo forgets companies that failed, which can flatter a test. In India,
where they are known, leaving them out changed the growth only from 13.6% to 13.3% a year.

**Every day.** After each market day GitHub makes new scores with Yahoo's prices (99.6% the same order as with the exchange's
own) and saves them on the branch [`record`](https://github.com/MADNi-7/trade-predictor/tree/record). An order only counts
from the first opening price after it was saved. Dividends and tax are left out everywhere.

## How the gold price is worked out

India imports nearly all its gold, so the price here is: world price in dollars x rupees per dollar x (1 + import duty).
The duty is 15% since 13 May 2026, and is set in `gold.py`. **If the government changes it, add a line there.** The
automatic website check compares the price with an Indian gold fund and warns you when that is needed. Against
the official IBJA closing rate this came within 0.65% on average over 28 days. It is one price for all of India, not for
one city. City rates differ a little, and GST and making charges are not included.

## How the worldwide list is made

`world.py` asks Yahoo's stock screener for every share on the main exchanges of 48 countries: about 63,000 listings.

- **Each company once.** Apple is also listed in Vienna, Buenos Aires and Bangkok, and such copies often show a wrong
  total value. A company is kept where it reports its results, if it trades enough there, or else where it trades most.
  Indian companies are kept at NSE, or at BSE if they are not on NSE.
- **Nothing lost.** A company that looks like a copy stays if nothing like it is listed anywhere else. Yahoo never gives
  more than 10,000 rows for one question, and then repeats the last ones without a word, so long lists are asked for in
  parts.
- **Values in rupees,** at the exchange rates of that moment. Shares that have not traded for 30 days are left out.

Yahoo has no list for some countries, such as the UAE, Vietnam, Pakistan, Bangladesh, Egypt, Nigeria, Kenya, the
Philippines, Colombia, Peru and Russia. A few companies are still listed twice, under two different names.

## Files

| File | Job |
|---|---|
| `shares.csv` | The 80 shares: today's NIFTY 50, plus 30 companies that used to be in it |
| `data.py` | Gets prices and repairs errors in them |
| `features.py` | Turns prices into what the model sees, and works out how each past trade ended |
| `gold.py` | The gold price, the reasons it moved, and its forecast |
| `model.py` | The prediction formulas |
| `train.py`, `train_gold.py` | Test on unseen years, then train the final versions |
| `compare_models.py` | Compares the simple model with boosted trees and deep learning |
| `train_on_colab.ipynb` | All the training code in one notebook for Google Colab |
| `make_colab_notebook.py` | Builds that notebook again after you change the code |
| `world.py` | Makes the list of companies worldwide, with charts for the biggest (about 10 minutes) |
| `quant.py` | The signals, the score and the portfolio rules, used by both the test and the website |
| `nse.py`, `quant_data.py` | Collect the exchange's daily files since 2005 (in India only), and turn them into the test table |
| `us.py` | Collects US prices for the same test in the United States |
| `train_quant.py`, `quant_on_colab.ipynb` | Compare, choose and test the quantitative system on Google Colab |
| `tips_data.py` | Counts what really happened after a million possible tips |
| `quant_live.py` | Makes new scores after each market day and moves the pretend portfolio |
| `app.py` | The server for your PC |
| `publish.py`, `.github/workflows/publish.yml` | Save the website as plain files, and update the live one by itself |
| `.github/workflows/next.yml` | Waits after each update, then starts the next one, until the market has closed |
| `check_site.mjs`, `.github/workflows/check.yml` | Checks the live website twice on every market day |
| `static/` | The pages: `js/pages/` has one file for each page, `js/live.js` has the live prices |
| `tests/` | Checks that the model never sees the future, that the sums are right, and that no company is lost or doubled |

## Live prices and updates

- **While a page is open,** new prices come straight from Yahoo Finance to the browser and move by themselves. If that
  stream is not available, the page keeps the prices from the last update.
- **GitHub updates the website by itself** about every 30 minutes on weekdays while the market is open, and at about
  7:47 am and 7:47 pm every day. GitHub's timer is often late or skips a turn, so each update also starts the next one
  until the market has closed. The timer still has to start the first one. The bottom of each page shows the time.
- The worldwide list is made twice a day. Prices of the companies on screen still move live, though some exchanges send
  them up to 20 minutes late. If Yahoo fails, the old list stays and everything else is updated as usual.
- The chances use finished market days only, so they change once a day, after the close.
- To update by hand, open the Actions tab, choose "Update website", then "Run workflow". GitHub pauses the automatic
  updates if nothing in the repository changes for 60 days; the same page has a button to turn them on again.

## The automatic check

At about 9:23 am and 1:53 pm on every weekday, GitHub looks at the live website like a visitor. It fails, and GitHub
emails you, if:

- a page or price file is missing, or prices are too old
- a share has an impossible price or chance
- live share prices do not arrive while the market is open
- the quant scores are missing, more than 5 days old, or the pretend portfolio makes an impossible jump
- the worldwide list is missing, more than 30 hours old, or much shorter than usual
- gold in India moves away from the calculated price, which means import duty has probably changed. Replayed over 2022 to
  2026, this noticed all three real duty changes within 6 days, with false alarms on 4 of 1,196 days.

It knows about market holidays, because it asks whether NIFTY 50 is trading. To run it yourself, use
`node check_site.mjs`, or the "Check website" button on the Actions tab.

## Train it again on Google Colab

1. If you changed the code, run `python make_colab_notebook.py` and push.
2. Open [the notebook in Colab](https://colab.research.google.com/github/MADNi-7/trade-predictor/blob/main/train_on_colab.ipynb).
3. Choose Runtime, then Run all. It takes about 20 minutes and downloads `trained_model.zip` at the end.
4. Unpack that file into the `models` folder, start the app again, and push the new files to update the website.

For the quantitative system, run `python nse.py` and `python quant_data.py in` on a PC in India, upload the two files from
`data` to the release `quant-data`, and run [its own notebook](https://colab.research.google.com/github/MADNi-7/trade-predictor/blob/main/quant_on_colab.ipynb).

## Run the checks

```powershell
python -m unittest discover tests
node --test tests/*.test.mjs
```

## Known limits

- Yahoo Finance is an unofficial source, meant for personal use. Prices can be wrong or late, and it could stop working.
  Jumps from company splits and bonus shares that Yahoo missed (Vedanta, Tata Motors, Trent, Adani Enterprises) are
  repaired in `data.py`.
- Total values of companies worldwide come straight from Yahoo. The biggest in each country look right, but a few smaller
  ones may be wrong, for example after shares were merged.
- The list includes companies that left the NIFTY 50, but not those that stopped trading altogether, so past results
  look slightly better than they should.
- The model knows nothing about news, company results or market holidays.
- In India, giving buy or sell advice to the public needs SEBI registration. The daily list shows which shares may move
  a lot, up or down. It is not a list of shares to buy.
