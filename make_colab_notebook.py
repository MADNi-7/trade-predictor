"""Makes the two notebooks for Google Colab.

train_on_colab.ipynb holds the training code for shares and gold. Run this again after changing any of the files below,
so Colab and the app stay the same. quant_on_colab.ipynb takes its code and its data from GitHub.
"""
import json
from pathlib import Path

ROOT = Path(__file__).parent
FILES = ["shares.csv", "data.py", "features.py", "model.py", "gold.py", "train.py", "train_gold.py", "compare_models.py"]

STEPS = [
    ("text", "# Bhaav: training\n\nTrains on Google's computers, not on your PC. Run the cells from top to bottom."),
    ("text", "## 1. Put the project files on this machine"),
    *[("code", f"%%writefile {name}\n{(ROOT / name).read_text(encoding='utf-8')}") for name in FILES],
    ("text", "## 2. Get share prices"),
    ("code", "!python data.py"),
    ("text", "## 3. Choose a model\n\nUses the practice years 2015 to 2020 only."),
    ("code", "!python compare_models.py practice"),
    ("code", "!python train.py practice"),
    ("text", "## 4. Final exam\n\nTests the chosen model on 2021 to 2026, years it has never seen, then trains the version the app uses."),
    ("code", "!python train.py exam"),
    ("text", "## 5. The other models on the same exam years\n\nFor comparison only. The choice was already made in step 3."),
    ("code", "!python compare_models.py exam"),
    ("text", "## 6. Gold\n\nThe same honest test: settings from 2015 to 2020, results from 2021 to 2026."),
    ("code", "!python train_gold.py practice"),
    ("code", "!python train_gold.py exam"),
    ("text", "## 7. Save the trained model\n\nDownloads one small file. Put its contents in the project's `models` folder."),
    ("code", "!zip -j trained_model.zip models/*.json && ls -lh trained_model.zip\n"
             "from google.colab import files\nfiles.download('trained_model.zip')"),
]


QUANT = [
    ("text", "# Bhaav: the quantitative system\n\nTests it on Google's computers, not on your PC. Choose Runtime, then Run all. It takes about 20 minutes."),
    ("text", "## 1. Get the code and the table\n\nThe table was made by `nse.py` and `quant_data.py`: every share that traded on NSE since 2005, also those that failed later, with numbers instead of names."),
    ("code", "BRANCH = 'main'\n!rm -rf bhaav && git clone -q --depth 1 --branch $BRANCH https://github.com/MADNi-7/trade-predictor bhaav\n%cd bhaav\n"
             "!mkdir -p data && cd data && for f in quant.parquet quant_index.parquet; do wget -q https://github.com/MADNi-7/trade-predictor/releases/download/quant-data/$f; done; ls -lh"),
    ("text", "## 2. Practice\n\nCompares four models and 48 sets of rules on 2010 to 2020, and picks one of each."),
    ("code", "!python train_quant.py practice"),
    ("text", "## 3. The exam\n\nTests only that choice on 2021 to 2026, years it has never seen. The result stands, good or bad."),
    ("code", "!python train_quant.py exam"),
    ("text", "## 4. The United States\n\nCollects the prices (about 15 minutes), then takes the same rules there. It also measures how much a test gains by forgetting the companies that failed, because Yahoo forgets them."),
    ("code", "!python -W ignore us.py && python -W ignore quant_data.py us"),
    ("code", "!python train_quant.py us"),
    ("text", "## 5. Save the results\n\nPut these files in the project's `models` folder."),
    ("code", "from google.colab import files\nfiles.download('models/quant.json')\nfiles.download('models/quant_us.json')"),
]


def cell(kind, text):
    base = {"cell_type": "markdown" if kind == "text" else "code", "metadata": {}, "source": text.splitlines(keepends=True)}
    return base if kind == "text" else {**base, "execution_count": None, "outputs": []}


def write(name, steps):
    notebook = {"cells": [cell(*step) for step in steps], "nbformat": 4, "nbformat_minor": 0,
                "metadata": {"accelerator": "GPU", "colab": {"gpuType": "T4", "provenance": []},
                             "kernelspec": {"name": "python3", "display_name": "Python 3"},
                             "language_info": {"name": "python"}}}
    (ROOT / name).write_text(json.dumps(notebook, indent=1), encoding="utf-8")
    print("Wrote", name)


if __name__ == "__main__":
    write("train_on_colab.ipynb", STEPS)
    write("quant_on_colab.ipynb", QUANT)
