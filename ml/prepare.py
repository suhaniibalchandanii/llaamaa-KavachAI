"""Prepare strict, speaker-disjoint CSV manifests from official LA protocols."""
import argparse
import csv
import hashlib
from pathlib import Path

FIELDS = ["path", "speaker", "label", "recording", "audio_hash", "language"]


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def official(protocol, audio, layout, columns=None, phase="eval"):
    for line in protocol.read_text().splitlines():
        if not line.strip():
            continue
        fields = line.split()
        if layout == "2021" and phase != "all" and fields[-1] != phase:
            continue
        if layout == "5":
            if columns is None:
                raise ValueError("Provide the official ASVspoof 5 metadata column positions")
            fields = [part.strip() for part in line.split(",")] if "," in line else fields
            speaker, recording, label = [fields[index - 1] for index in columns]
        else:
            speaker, recording = fields[:2]
            label = fields[4] if layout == "2019" else fields[5]
        if label not in {"bonafide", "spoof"}:
            raise ValueError(f"Unknown official label: {label}")
        recording = Path(recording).stem
        path = (audio / f"{recording}.flac").resolve(strict=True)
        yield dict(path=str(path), speaker=speaker, recording=recording,
                   label=int(label == "spoof"), audio_hash=digest(path), language="")


def read_manifest(path):
    with Path(path).open(newline="") as source:
        rows = list(csv.DictReader(source))
    if not rows:
        raise ValueError(f"Empty manifest: {path}")
    return rows


def validate(*groups):
    for i, current in enumerate(groups):
        for key in ("speaker", "recording", "audio_hash"):
            values = {row[key] for row in current}
            if "" in values:
                raise ValueError(f"Missing {key} in split {i + 1}")
            for earlier in groups[:i]:
                if values.intersection(row[key] for row in earlier):
                    raise ValueError(f"Cross-split {key} overlap. Use disjoint data.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--layout", required=True, choices=["2019", "2021", "5"])
    parser.add_argument("--protocol", required=True, type=Path)
    parser.add_argument("--audio", required=True, type=Path, help="Directory of FLAC files")
    parser.add_argument("--phase", choices=["eval", "progress", "hidden", "all"], default="eval")
    parser.add_argument("--columns", type=int, nargs=3, metavar=("SPEAKER", "RECORDING", "LABEL"),
                        help="1-based columns for ASVspoof 5 train or dev metadata")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.layout == "5" and (not args.columns or min(args.columns) < 1 or len(set(args.columns)) != 3):
        parser.error("ASVspoof 5 requires three distinct positive --columns")
    with args.out.open("w", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(official(args.protocol, args.audio, args.layout, args.columns, args.phase))


if __name__ == "__main__":
    main()
