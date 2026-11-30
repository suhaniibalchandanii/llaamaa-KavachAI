"""Shared acoustic processing for training and serving."""
import io
import subprocess

import librosa
import numpy as np
import parselmouth
import soundfile as sf

RATE = 16000
WINDOW = 4 * RATE
STRIDE = 2 * RATE
HOP = 160
FFT = 512


def load(source):
    try:
        with sf.SoundFile(source) as file:
            rate = file.samplerate
            audio = file.read(60 * rate if isinstance(source, io.BytesIO) else -1,
                              dtype="float32", always_2d=True)
        audio = audio.mean(axis=1)
        if rate != RATE and audio.size:
            audio = librosa.resample(audio, orig_sr=rate, target_sr=RATE)
    except sf.LibsndfileError:
        if not isinstance(source, io.BytesIO):
            raise
        decoded = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", "pipe:0", "-t", "60",
             "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
            input=source.getvalue(), capture_output=True, check=True, timeout=15,
        )
        audio = np.frombuffer(decoded.stdout, dtype="<f4")
    if not audio.size or not np.isfinite(audio).all():
        raise ValueError("Audio is empty or invalid")
    return audio[:60 * RATE] if isinstance(source, io.BytesIO) else audio


def clean(audio, denoise=False):
    if denoise and len(audio) >= FFT:
        spectrum = librosa.stft(audio, n_fft=FFT, hop_length=HOP)
        magnitude = np.abs(spectrum)
        floor = np.percentile(magnitude, 15, axis=1, keepdims=True)
        gain = np.clip(1 - 1.5 * floor / np.maximum(magnitude, 1e-7), 0.2, 1)
        audio = librosa.istft(spectrum * gain, hop_length=HOP, length=len(audio))
    peak = np.max(np.abs(audio))
    if peak < 0.004:
        return np.zeros_like(audio)
    audio, _ = librosa.effects.trim(audio, top_db=32, frame_length=FFT, hop_length=HOP)
    return audio * (0.9 / max(peak, 1e-7))


def fit_window(audio):
    return librosa.util.fix_length(audio[:WINDOW], size=WINDOW)


def rolling(audio):
    for start in range(0, max(1, len(audio) - WINDOW + STRIDE), STRIDE):
        yield start / RATE, fit_window(audio[start:start + WINDOW])


def augment(audio, rng):
    shift = int(rng.integers(-480, 481))
    audio = np.roll(audio, shift)
    if shift > 0:
        audio[:shift] = 0
    elif shift < 0:
        audio[shift:] = 0
    audio *= 10 ** (rng.uniform(-6, 6) / 20)
    rms = np.sqrt(np.mean(audio ** 2))
    audio += rng.normal(0, rms / 10 ** (rng.uniform(15, 30) / 20), len(audio))
    audio = np.clip(audio, -1, 1)
    if rng.random() < 0.5:
        narrowband = librosa.resample(audio, orig_sr=RATE, target_sr=8000)
        buffer = io.BytesIO()
        sf.write(buffer, narrowband, 8000, format="WAV", subtype="ULAW")
        buffer.seek(0)
        narrowband, _ = sf.read(buffer, dtype="float32")
        audio = librosa.resample(narrowband, orig_sr=8000, target_sr=RATE)
    return fit_window(audio)


def segment(audio, rng=None):
    audio = clean(audio)
    excess = max(0, len(audio) - WINDOW)
    start = int(rng.integers(0, excess + 1)) if rng is not None else excess // 2
    window = fit_window(audio[start:])
    return augment(window, rng) if rng is not None else window


def prosody(audio, frames):
    sound = parselmouth.Sound(audio, sampling_frequency=RATE)
    pitch = sound.to_pitch(time_step=0.01, pitch_floor=65, pitch_ceiling=500)
    harmonicity = sound.to_harmonicity_cc(time_step=0.01, minimum_pitch=65)
    times = np.arange(frames) * HOP / RATE
    pitch_values = np.interp(times, pitch.xs(), pitch.selected_array["frequency"], left=0, right=0)
    hnr = np.interp(times, harmonicity.xs(), np.maximum(harmonicity.values[0], 0), left=0, right=0)
    jitter = np.zeros(frames)
    shimmer = np.zeros(frames)
    for start in range(0, frames, 50):
        stop = min(start + 50, frames)
        chunk = audio[start * HOP:stop * HOP]
        if len(chunk) < RATE // 5 or not np.any(chunk):
            continue
        try:
            local = parselmouth.Sound(chunk, sampling_frequency=RATE)
            pulses = parselmouth.praat.call(local, "To PointProcess (periodic, cc)", 65, 500)
            jitter[start:stop] = parselmouth.praat.call(
                pulses, "Get jitter (local)", 0, 0, 0.002, 0.0154, 1.3
            )
            shimmer[start:stop] = parselmouth.praat.call(
                [local, pulses], "Get shimmer (local)", 0, 0, 0.002, 0.0154, 1.3, 1.6
            )
        except parselmouth.PraatError:
            continue
    return np.stack([pitch_values, jitter, shimmer, hnr])


def features(audio):
    mel = librosa.feature.melspectrogram(y=audio, sr=RATE, n_fft=FFT, hop_length=HOP, n_mels=80)
    log_mel = librosa.power_to_db(mel, ref=1.0)
    mfcc = librosa.feature.mfcc(S=log_mel, n_mfcc=20)
    magnitude = np.abs(librosa.stft(audio, n_fft=FFT, hop_length=HOP))
    channels = np.concatenate([
        log_mel, mfcc, librosa.feature.delta(mfcc), librosa.feature.delta(mfcc, order=2),
        librosa.feature.spectral_centroid(S=magnitude, sr=RATE),
        librosa.feature.spectral_bandwidth(S=magnitude, sr=RATE),
        librosa.feature.spectral_rolloff(S=magnitude, sr=RATE),
        librosa.feature.zero_crossing_rate(audio, frame_length=FFT, hop_length=HOP),
        librosa.feature.rms(y=audio, frame_length=FFT, hop_length=HOP),
        prosody(audio, mel.shape[1]),
    ])
    return np.nan_to_num(channels.T, nan=0, posinf=0, neginf=0).astype(np.float32)
