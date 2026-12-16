"""Packs the training code into one notebook for Google Colab: train_on_colab.ipynb.

Run this again after changing any of the files below, so Colab and the app stay the same.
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


def cell(kind, text):
    base = {"cell_type": "markdown" if kind == "text" else "code", "metadata": {}, "source": text.splitlines(keepends=True)}
    return base if kind == "text" else {**base, "execution_count": None, "outputs": []}


if __name__ == "__main__":
    notebook = {"cells": [cell(*step) for step in STEPS], "nbformat": 4, "nbformat_minor": 0,
                "metadata": {"accelerator": "GPU", "colab": {"gpuType": "T4", "provenance": []},
                             "kernelspec": {"name": "python3", "display_name": "Python 3"},
                             "language_info": {"name": "python"}}}
    (ROOT / "train_on_colab.ipynb").write_text(json.dumps(notebook, indent=1), encoding="utf-8")
    print("Wrote train_on_colab.ipynb")
