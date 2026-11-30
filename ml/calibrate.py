"""Fit fraud fusion on independent labeled call-level data."""
import argparse
import csv
import json
from pathlib import Path

from sklearn.linear_model import LogisticRegression


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--out", type=Path, default=Path("models/calibration.json"))
    args = parser.parse_args()
    with args.csv.open(newline="") as source:
        rows = list(csv.DictReader(source))
    columns = ("context_score", "acoustic_score", "speaker_inconsistency")
    features = []
    labels = []
    for row in rows:
        scores = [float(row[key]) if row[key].strip() else 0.0 for key in columns]
        if any(not 0 <= value <= 1 for value in scores):
            raise ValueError("Scores must be in [0, 1]")
        features.append(scores + [float(bool(row[key].strip())) for key in columns[1:]])
        labels.append(int(row["fraud"]))
    if set(labels) != {0, 1}:
        raise ValueError("Calibration needs independently labeled fraud and genuine calls")
    model = LogisticRegression().fit(features, labels)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"intercept": float(model.intercept_[0]),
                                    "weights": model.coef_[0].tolist()}, indent=2))


if __name__ == "__main__":
    main()
