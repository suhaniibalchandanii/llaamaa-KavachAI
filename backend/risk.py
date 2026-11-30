"""Deterministic multilingual conversation signals and optional calibrated fusion."""
import json
import re
import unicodedata
from pathlib import Path

RULES = {
    "Payment request": (0.48, r"₹\s*\d|\b(?:rupees?|transfer|upi|pay|paise|bhejo|bhej do|lakh|hazaar)\b|पैसे|भेजो|रुपये|పంపు|డబ్బు|పணம்|அனுப்பு"),
    "Urgency": (0.24, r"\b(?:urgent|immediately|right now|jaldi|abhi|turant|hurry)\b|जल्दी|तुरंत|अभी|వెంటనే|அவசர|உடனே"),
    "Distress or secrecy": (0.28, r"\b(?:accident|hospital|emergency|don.t tell|kisi ko mat|kidnap)\b|एक्सीडेंट|हादसा|अस्पताल|ప్రమాదం|விபத்து"),
    "Credential request": (0.56, r"\b(?:otp|one.time password|pin|cvv|password)\b|ओटीपी|ஓடிபி|ఓటీపీ"),
    "Threat or coercion": (0.32, r"\b(?:arrest|police|freeze|suspend|blocked|block ho|band ho|legal action)\b|गिरफ्तार|बंद हो|బ్లాక్|முடக்க"),
}


def assess(transcript, acoustic=None, inconsistency=None, calibration=None):
    normalized = unicodedata.normalize("NFKC", transcript).casefold()
    matches = [(name, weight) for name, (weight, pattern) in RULES.items()
               if re.search(pattern, normalized)]
    context = min(1.0, sum(weight for _, weight in matches))
    values = [context, acoustic if acoustic is not None else 0,
              inconsistency if inconsistency is not None else 0,
              float(acoustic is not None), float(inconsistency is not None)]
    fused = max(context, 0.9 * values[1], 0.4 * values[2])
    calibrated = False
    if calibration and Path(calibration).is_file() and transcript.strip() and acoustic is not None:
        import math
        parameters = json.loads(Path(calibration).read_text())
        logit = parameters["intercept"] + sum(a * b for a, b in zip(values, parameters["weights"], strict=True))
        fused = 1 / (1 + math.exp(-max(-60, min(60, logit))))
        calibrated = True
    if not transcript.strip() and acoustic is None:
        level = "uncertain"
        fused = None
    elif fused >= 0.65:
        level = "high"
    elif fused >= 0.3 or not transcript.strip():
        level = "uncertain"
    else:
        level = "low"
    return {"level": level, "score": None if fused is None else round(fused, 3),
            "signals": [name for name, _ in matches], "calibrated": calibrated}


SCENARIOS = {
    "family": ("Genuine family call", "Mummy, main ghar pahunch gaya. Kal baat karte hain.", 0.08),
    "clone": ("Cloned family voice", "Mummy, mera accident ho gaya hai, jaldi ₹30,000 bhejo.", 0.92),
    "bank": ("Fake bank official", "Main bank se bol raha hoon. Abhi OTP batao ya account block ho jayega.", 0.12),
}
