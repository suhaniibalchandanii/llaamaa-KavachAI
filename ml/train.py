"""Train the acoustic detector and score held-out recordings."""
import argparse
import json
from pathlib import Path

import numpy as np
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score, roc_curve)

from ml.audio import features, load, segment
from ml.prepare import read_manifest, validate


def network(shape):
    from tensorflow import keras
    from tensorflow.keras import layers

    def excite(sequence, channels):
        gate = layers.GlobalAveragePooling1D()(sequence)
        gate = layers.Dense(channels // 8, activation="relu")(gate)
        gate = layers.Dense(channels, activation="sigmoid")(gate)
        return layers.Multiply()([sequence, layers.Reshape((1, channels))(gate)])

    inputs = layers.Input(shape=shape)
    x = layers.Conv1D(64, 5, padding="same")(inputs)
    x = layers.BatchNormalization()(x)
    x = layers.Activation("relu")(x)
    x = layers.MaxPooling1D(2)(x)
    x = excite(layers.Conv1D(128, 3, padding="same", activation="relu")(x), 128)
    x = excite(layers.Conv1D(256, 3, padding="same", activation="relu")(x), 256)
    x = layers.GlobalAveragePooling1D()(x)
    x = layers.Dense(128, activation="relu")(x)
    x = layers.Dropout(0.3)(x)
    model = keras.Model(inputs, layers.Dense(1, activation="sigmoid")(x))
    model.compile(optimizer=keras.optimizers.Adam(0.001), loss="binary_crossentropy")
    return model


def fit_stats(rows):
    total = squares = count = 0
    for row in rows:
        x = features(segment(load(row["path"]))).astype(np.float64)
        total += x.sum(axis=0)
        squares += (x ** 2).sum(axis=0)
        count += len(x)
    mean = total / count
    return mean.astype("float32"), np.sqrt(np.maximum(squares / count - mean ** 2, 1e-6)).astype("float32")


def batches(rows, mean, std, training=False):
    from tensorflow import keras

    class Dataset(keras.utils.Sequence):
        def __init__(self):
            super().__init__()
            self.rng = np.random.default_rng(42)
            self.indices = np.arange(len(rows))
            self.on_epoch_end()

        def __len__(self):
            return (len(rows) + 31) // 32

        def on_epoch_end(self):
            if training:
                self.rng.shuffle(self.indices)

        def __getitem__(self, index):
            batch = [rows[idx] for idx in self.indices[index * 32:(index + 1) * 32]]
            inputs = [features(segment(load(row["path"]), self.rng if training else None)) for row in batch]
            return (np.stack(inputs) - mean) / std, np.array([int(row["label"]) for row in batch])

    return Dataset()


def metrics(truth, scores):
    predictions = scores >= 0.5
    fpr, tpr, _ = roc_curve(truth, scores)
    index = np.argmin(np.abs(fpr + tpr - 1))
    return {
        "accuracy": accuracy_score(truth, predictions),
        "precision": precision_score(truth, predictions, zero_division=0),
        "recall": recall_score(truth, predictions, zero_division=0),
        "f1": f1_score(truth, predictions, zero_division=0),
        "confusion_matrix": confusion_matrix(truth, predictions, labels=[0, 1]).tolist(),
        "roc_auc": roc_auc_score(truth, scores),
        "eer_nearest_operating_point": float((fpr[index] + 1 - tpr[index]) / 2),
    }


def main():
    from tensorflow import keras

    parser = argparse.ArgumentParser(description=__doc__)
    for split in ("train", "dev", "test", "regional"):
        parser.add_argument("--" + split, required=split in {"train", "dev", "test"})
    parser.add_argument("--out", type=Path, default=Path("models"))
    parser.add_argument("--epochs", type=int, choices=range(1, 51), default=50)
    args = parser.parse_args()
    keras.utils.set_random_seed(42)
    paths = filter(None, (args.train, args.dev, args.test, args.regional))
    train, dev, test, *regional = groups = [read_manifest(path) for path in paths]
    validate(*groups)
    for split in groups:
        if {row["label"] for row in split} != {"0", "1"}:
            raise ValueError("Each split must have genuine and spoof labels")
    args.out.mkdir(parents=True, exist_ok=True)
    mean, std = fit_stats(train)
    np.savez(args.out / "normalization.npz", mean=mean, std=std)
    training = batches(train, mean, std, True)
    validation = batches(dev, mean, std)
    x, _ = training[0]
    model = network(x.shape[1:])
    counts = np.bincount([int(row["label"]) for row in train])
    checkpoint = args.out / "detector.keras"
    model.fit(training, validation_data=validation, epochs=args.epochs,
              class_weight={i: len(train) / (2 * int(n)) for i, n in enumerate(counts)},
              callbacks=[keras.callbacks.EarlyStopping(monitor="val_loss", patience=5),
                         keras.callbacks.ModelCheckpoint(checkpoint, save_best_only=True)])
    model = keras.models.load_model(checkpoint)
    result = {}
    for name, rows in zip(["ASVspoof evaluation", "Regional evaluation"], [test, *regional]):
        datasets = {"all": rows}
        if name.startswith("Regional"):
            for language in sorted({row.get("language", "") for row in rows} - {""}):
                datasets[language] = [row for row in rows if row["language"] == language]
        result[name] = {}
        for subset, entries in datasets.items():
            truth = [int(row["label"]) for row in entries]
            if len(set(truth)) < 2:
                result[name][subset] = {"samples": len(entries), "status": "both labels required"}
                continue
            scores = model.predict(batches(entries, mean, std), verbose=0).ravel()
            result[name][subset] = metrics(truth, scores)
    report = json.dumps(result, indent=2)
    (args.out / "evaluation.json").write_text(report)
    print(report)


if __name__ == "__main__":
    main()
