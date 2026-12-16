# Trade predictor

Pick an Indian share, an amount and a holding time. The app shows:

- the chance that the trade ends in a profit after costs
- how much you could gain or lose, as a range that 8 in 10 similar trades should stay inside
- the chance of reaching a target, if you sell as soon as the share gets there
- the five shares most likely to jump 2% or more on the next market day
- how often all of this was right on years it had never seen

It is a study project, not investment advice.

**Live website:** https://madni-7.github.io/trade-predictor/

## Run the app on your PC

```powershell
pip install -r requirements.txt
python app.py
```

Then open http://localhost:5000. It needs the internet, because it gets the latest prices from Yahoo Finance.

## What it predicts

You decide after the market closes. The trade buys at the next day's opening price and sells at the closing price
after 1 week, 2 weeks or 1 month (5, 10 or 20 trading days). Costs of 0.35% are taken off: about 0.22% in government
and exchange charges, 0.03% for the demat fee and 0.10% for not getting exactly the quoted price. Income tax is not
included. The demat fee is a flat amount, so very small trades cost a little more than this.

## How good is it?

Tested on 2021 to 2026. To predict each year, it learnt only from trades that had finished before that year began.

| Held for | Right about profit or loss | Always giving the usual answer | Results inside the 80% range |
|---|---|---|---|
| 1 week | 53.0% | 52.8% | 80.4% |
| 2 weeks | 51.0% | 50.3% | 80.1% |
| 1 month | 50.7% | 53.3% | 80.2% |

**Selling early, at a target (held for up to 1 month)**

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

- **Profit or loss is close to a coin flip.** The model was not clearly better than always giving the usual answer.
- **The range of gains and losses is dependable overall.** It aimed for 80% and got 80%. It is a little too narrow for
  calm shares (about 75% stayed inside) and a little too wide for jumpy ones (about 85%).
- **Short trades lose to costs.** After costs, the average 1-week trade lost 0.10%, while the average 1-month trade
  made 1.12%.
- **Target chances are very dependable.** They were within about 2 points of what really happened.
- **The list finds jumpy shares, not safe ones.** They are twice as likely as any other share to jump, and
  also twice as likely to fall.
- **Fancier models did not help.** Boosted trees and deep learning (GRU) were compared on 2015 to 2020. For profit or
  loss the simple model had the lowest error for all three holding times, and for daily jumps it was almost as good.

### Why it does not promise a 95% chance of profit

Nobody can do that honestly. A 95% chance is possible only by selling at a tiny gain: from 2015 to 2026, a share held
for up to 1 month reached +0.1% after costs 95.1% of the time. But the trades that missed lost 9.1% on average, so the
average trade still lost 0.35%. Winning often is not the same as making money.

## Files

| File | Job |
|---|---|
| `shares.csv` | The 80 shares: today's NIFTY 50, plus 30 companies that used to be in it |
| `data.py` | Gets prices and repairs errors in them |
| `features.py` | Turns prices into what the model sees, and works out how each past trade ended |
| `model.py` | The prediction formula |
| `train.py` | Tests the model on unseen years, then trains the final version |
| `compare_models.py` | Compares the simple model with boosted trees and deep learning |
| `train_on_colab.ipynb` | All the training code in one notebook for Google Colab |
| `make_colab_notebook.py` | Builds that notebook again after you change the code |
| `app.py`, `static/` | The web app |
| `publish.py` | Saves the whole website as plain files for GitHub Pages |
| `.github/workflows/publish.yml` | Makes GitHub update the live website by itself |
| `tests/` | Checks that the model never sees the future and that profits are worked out correctly |

## Train it again on Google Colab

1. If you changed the code, run `python make_colab_notebook.py`.
2. Push the code, then open
   [the notebook in Colab](https://colab.research.google.com/github/MADNi-7/trade-predictor/blob/main/train_on_colab.ipynb).
3. Choose Runtime, then Run all. It takes about 20 minutes and downloads `trained_model.zip` at the end.
4. Unpack that file into the `models` folder, then start the app again. To update the live website, push the new files.

## Run the checks

```powershell
python -m unittest discover tests
```

## The live website

GitHub gets new prices, works out the answers for all 80 shares and updates the website by itself:

- **About every 30 minutes while the market is open**, from 9:41 am to 4:11 pm India time on weekdays. The site then
  shows the current price of each share, and how the shares on the daily list are doing so far.
- **Every 12 hours**, at about 7:47 am and 7:47 pm, every day.

GitHub sometimes starts late or skips a turn. The page shows when it was last updated, and looks for new prices every
5 minutes while it stays open. The chances use finished market days only, so they change once a day, after the close.

To update it by hand, open the Actions tab, choose "Update website", then "Run workflow". GitHub pauses the automatic
updates if nothing in the repository changes for 60 days; the same page has a button to turn them on again.

## Known limits

- The list includes companies that left the NIFTY 50, but not those that stopped trading altogether, so past results
  look slightly better than they should.
- Yahoo Finance is an unofficial source, meant for personal use. Prices can be wrong or late. Jumps from company splits and bonus shares that
  Yahoo missed (Vedanta, Tata Motors, Trent, Adani Enterprises) are repaired in `data.py`.
- The model sees only prices, trading volume, the NIFTY 50 and India VIX. It knows nothing about news or company results.
- The daily list does not know about market holidays. On a holiday it is for the next day the market opens.
- In India, giving buy or sell tips to the public needs SEBI registration. The list shows which shares may move a lot,
  up or down. It is not a list of shares to buy.
