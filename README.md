# Trade predictor

Pick an Indian share, an amount and a holding time. The app shows:

- the chance that the trade ends in a profit after costs
- how much you could gain or lose, as a range that 8 in 10 similar trades should stay inside
- how often it was right on years it had never seen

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

- **Profit or loss is close to a coin flip.** The model was not clearly better than always giving the usual answer.
- **The range of gains and losses is dependable overall.** It aimed for 80% and got 80%. It is a little too narrow for
  calm shares (about 75% stayed inside) and a little too wide for jumpy ones (about 85%).
- **Short trades lose to costs.** After costs, the average 1-week trade lost 0.10%, while the average 1-month trade
  made 1.12%.
- **Fancier models did not help.** Boosted trees and deep learning (GRU) were compared on 2015 to 2020, and the simple
  model had the lowest error for all three holding times. That is why the app uses it.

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
| `.github/workflows/publish.yml` | Makes GitHub update the live website every weekday after the market closes |
| `tests/` | Checks that the model never sees the future and that profits are worked out correctly |

## Train it again on Google Colab

1. If you changed the code, run `python make_colab_notebook.py`.
2. Open https://colab.research.google.com, choose Upload, and pick `train_on_colab.ipynb`.
3. Choose Runtime, then Run all. It downloads `trained_model.zip` at the end.
4. Unpack that file into the `models` folder, then start the app again. To update the live website, push the new files.

## Run the checks

```powershell
python -m unittest discover tests
```

## The live website

GitHub gets new prices, works out the answers for all 80 shares and updates the website at about 4:45 pm India time on
weekdays. To update it by hand, open the Actions tab, choose "Update website", then "Run workflow". GitHub pauses the
daily update if nothing in the repository changes for 60 days; the same page has a button to turn it on again.

## Known limits

- The list includes companies that left the NIFTY 50, but not those that stopped trading altogether, so past results
  look slightly better than they should.
- Yahoo Finance is an unofficial source, meant for personal use. Prices can be wrong or late. Jumps from company splits and bonus shares that
  Yahoo missed (Vedanta, Tata Motors, Trent, Adani Enterprises) are repaired in `data.py`.
- The model sees only prices, trading volume, the NIFTY 50 and India VIX. It knows nothing about news or company results.
- In India, giving buy or sell tips to the public needs SEBI registration. Keep this for study and practice.
