"""Kavach API and same-origin React Native Web export."""
import io
import logging
import os
import re
import secrets
import subprocess
from functools import lru_cache
from pathlib import Path
from threading import Lock

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.risk import SCENARIOS, assess

app = FastAPI(title="Kavach AI", version="1.0.0")
model_dir = Path(os.getenv("KAVACH_MODEL_DIR", "models"))
whisper_dir = os.getenv("KAVACH_WHISPER_DIR", "")
profiles = {}
profiles_lock = Lock()
logger = logging.getLogger(__name__)
LIMIT = 12 * 1024 * 1024


class Contact(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    phone: str = Field(pattern=r"^\+?[0-9][0-9 ()-]{5,17}$")


class Contacts(BaseModel):
    contacts: list[Contact] = Field(max_length=100)


class Transcript(BaseModel):
    transcript: str = Field(max_length=10000)


@app.get("/api/health")
def health():
    from importlib.util import find_spec

    return {
        "status": "ok",
        "detector_configured": bool(find_spec("tensorflow")) and all(
            (model_dir / name).is_file() for name in ("detector.keras", "normalization.npz")
        ),
        "whisper_configured": bool(find_spec("faster_whisper")) and bool(whisper_dir)
        and Path(whisper_dir).is_dir(),
    }


@app.post("/api/contacts/validate")
def contacts(payload: Contacts):
    # Storage stays with the client so the address book works offline.
    normalized = []
    for entry in payload.contacts:
        name = entry.name.strip()
        phone = re.sub(r"[ ()-]", "", entry.phone)
        if not name or not 7 <= len(phone.lstrip("+")) <= 15:
            raise HTTPException(422, "Enter a contact name and a phone number with 7 to 15 digits")
        normalized.append({"name": name, "phone": phone})
    return {"contacts": normalized}


@app.get("/api/scenarios")
def scenarios():
    return [{"id": key, "title": row[0]} for key, row in SCENARIOS.items()]


@app.get("/api/scenarios/{scenario}")
def simulate(scenario: str):
    if scenario not in SCENARIOS:
        raise HTTPException(404, "Unknown scenario")
    title, transcript, acoustic = SCENARIOS[scenario]
    return {"mode": "simulation", "title": title, "transcript": transcript,
            "acoustic_score": acoustic, **assess(transcript, acoustic)}


@app.post("/api/analyze/text")
def analyze_text(payload: Transcript):
    return {"mode": "transcript_only", "transcript": payload.transcript, **assess(payload.transcript)}


def decode(upload):
    from ml.audio import load

    data = upload.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, "Choose an audio file under 12 MiB")
    try:
        return load(io.BytesIO(data))
    except (ValueError, subprocess.SubprocessError, OSError) as error:
        raise HTTPException(422, "Audio could not be read. Try speaking again.") from error
    finally:
        upload.file.close()


@lru_cache(maxsize=1)
def detector():
    import numpy as np
    from tensorflow import keras

    model = keras.models.load_model(model_dir / "detector.keras", compile=False)
    with np.load(model_dir / "normalization.npz") as stats:
        return model, stats["mean"], stats["std"]


@lru_cache(maxsize=1)
def whisper():
    from faster_whisper import WhisperModel

    return WhisperModel(whisper_dir, device="cpu", compute_type="int8", local_files_only=True)


def speaker_vector(audio):
    import librosa
    import numpy as np
    from ml.audio import FFT, HOP, RATE, clean

    audio = clean(audio)
    if len(audio) < RATE or not np.any(audio):
        raise HTTPException(422, "Speak clearly for at least one second and try again")
    x = librosa.feature.mfcc(y=audio, sr=RATE, n_mfcc=20, n_fft=FFT, hop_length=HOP)[1:]
    vector = np.concatenate([x.mean(axis=1), x.std(axis=1)])
    return vector / max(np.linalg.norm(vector), 1e-7)


def get_profile(token):
    with profiles_lock:
        profile = profiles.get(token)
    if profile is None:
        raise HTTPException(404, "Voice reference expired or was removed")
    return profile


@app.post("/api/voice/register")
def register_voice(audio: UploadFile = File(...), consent: bool = Form(False)):
    if not consent:
        raise HTTPException(400, "Explicit consent is required for voice enrollment")
    vector = speaker_vector(decode(audio))
    token = secrets.token_urlsafe(24)
    with profiles_lock:
        if len(profiles) >= 250:
            raise HTTPException(503, "Enrollment capacity reached. Remove an unused voice reference.")
        profiles[token] = vector
    return {"profile_token": token, "storage": "temporary in-memory features", "method": "MFCC baseline"}


@app.delete("/api/voice/{token}")
def remove_voice(token: str):
    with profiles_lock:
        profiles.pop(token, None)
    return {"status": "removed"}


@app.post("/api/voice/verify")
def verify_voice(audio: UploadFile = File(...), profile_token: str = Form(...)):
    import numpy as np

    reference = get_profile(profile_token)
    score = np.clip(speaker_vector(decode(audio)) @ reference, -1, 1)
    return {"similarity": float(score), "method": "MFCC baseline", "identity_confirmed": False}


@app.post("/api/analyze/audio")
def analyze_audio(audio: UploadFile = File(...), transcript: str = Form("", max_length=10000),
                  profile_token: str = Form("")):
    import numpy as np
    from ml.audio import clean, features, rolling, RATE

    recording = decode(audio)
    windows = []
    warnings = []
    configured = health()
    usable = np.max(np.abs(recording)) >= 0.004
    if not usable:
        warnings.append("Audio was too quiet. Speak closer to the microphone and try again.")
    if usable and configured["whisper_configured"] and not transcript.strip():
        try:
            denoised = clean(recording, denoise=True)
            chunks, _ = whisper().transcribe(denoised, vad_filter=True, task="transcribe")
            transcript = " ".join(chunk.text.strip() for chunk in chunks if chunk.avg_logprob >= -1.2)
            if not transcript:
                warnings.append("Speech was unclear. Please repeat or type what you heard.")
        except (ValueError, RuntimeError, OSError):
            logger.exception("Transcription failed")
            warnings.append("Transcription unavailable. You can type what you heard.")
    elif not transcript.strip():
        warnings.append("Transcription weights are unavailable. You can type what you heard.")
    if usable and configured["detector_configured"]:
        try:
            model, mean, std = detector()
            for start, window in rolling(recording):
                if np.max(np.abs(window)) >= 0.004:
                    x = (features(clean_window(window)) - mean) / std
                    score = float(model(x[np.newaxis], training=False).numpy()[0, 0])
                    windows.append({"start": start, "score": round(score, 4)})
        except (ValueError, RuntimeError, OSError):
            logger.exception("Acoustic model failed")
            warnings.append("Acoustic model could not run.")
            windows.clear()
    if not configured["detector_configured"]:
        warnings.append("Acoustic model weights are unavailable. No synthetic-speech prediction was made.")
    acoustic = max((window["score"] for window in windows), default=None)
    inconsistency = None
    if profile_token and usable and len(recording) >= RATE:
        try:
            reference = get_profile(profile_token)
            similarity = float(np.clip(speaker_vector(recording) @ reference, -1, 1))
            inconsistency = (1 - similarity) / 2
        except HTTPException:
            warnings.append("Voice reference unavailable. Verify using the saved number.")
    return {"mode": "model" if acoustic is not None else "acoustic_unavailable",
            "transcript": transcript, "acoustic_score": acoustic,
            "speaker_inconsistency": inconsistency, "windows": windows, "warnings": warnings,
            **assess(transcript, acoustic, inconsistency, model_dir / "calibration.json")}


def clean_window(window):
    from ml.audio import clean, fit_window

    return fit_window(clean(window))


web = Path(os.getenv("KAVACH_WEB_DIR", "web"))
if web.is_dir():
    app.mount("/", StaticFiles(directory=web, html=True), name="web")
