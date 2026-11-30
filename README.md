# Kavach AI

**Trust the person, not just the voice.**

A voice-first scam-call prototype for Indian households. Kavach flags suspicious call cues and guides the user to verify through a number already saved on their device.

## Start the judging demo

From the repository root, with Docker and Compose installed:

```sh
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). FastAPI serves the actual Expo React Native Web app and API on the same port. A secret key, `.env`, dataset and model weights are all optional. The first image build needs network access for base images and public dependencies. Stop with `docker compose down`.

### Demo walkthrough

1. Choose **Set up voice**. Select Hindi, English, Hinglish, Tamil or Telugu, or use the microphone to say “Hindi mein baat karo.” Browser voice commands depend on the browser’s service. In compatible browsers, TTS uses the selected installed voice. On Android/iOS, voice commands use local server Whisper when configured. Use headphones if the spoken warning should be heard privately.
2. Save a trusted contact. Contacts are stored on the device and available without internet while the app is open. Enrollment explicitly asks permission and only keeps temporary derived voice features on the server. Restarting the server clears enrolled references.
3. Play the genuine family, cloned family or fake bank call. Choose **Analyse this call**. The clone and bank examples produce red warnings. Their audio is spoken by device TTS and their synthetic-speech scores are labeled simulations. The transcript risk rules run on the actual scenario text.
4. Ask “Kya yeh sach mein mera beta hai?” or tap **Verify with a saved number**. Select the saved contact. Use **Confirm simulated callback** or say “Haan, call lagao.” The callback uses the displayed number. The demo contact is available for scenarios with an empty address book.
5. Choose block or report, then confirm or cancel. These actions and the callback are local simulations. Under **Analyse**, record a permitted sample or enter a transcript to try live input. Missing weights give an explicit unavailable message. The browser microphone requires HTTPS or localhost.

The UI labels are English. Onboarding, warning and verification prompts are localized. Installed voices, browser recognition, background noise and code-switching affect accuracy. Multilingual rule matching supports common cues and has no measured accent coverage. The default MFCC speaker-reference baseline is channel-sensitive and its similarity is only a weak signal. It never confirms identity. A low score can miss fraud.

## Run without Docker

Requires Python 3.11, Node 22, FFmpeg and libsndfile.

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm --prefix mobile ci
npm --prefix mobile run export -- --max-workers 2
KAVACH_WEB_DIR=mobile/dist uvicorn backend.app:app --host 0.0.0.0 --port 3000
```

For native development, use the Expo SDK 52 toolchain or a matching native development build. Run the backend, then `cd mobile && EXPO_PUBLIC_API_URL=http://YOUR_LAN_ADDRESS:3000 npm start`. Android emulator defaults to `http://10.0.2.2:3000`. Use an HTTPS backend for a deployed build. Browser recording with configured weights can display an interim result every two seconds after the first four seconds. A slow inference skips interim windows while a request is in flight. At stop, the server analyses all rolling windows in the recording. Native recording currently submits on stop.

## Prepare and train the acoustic model

Obtain the official data and keys from [ASVspoof 2019](https://www.asvspoof.org/index2019.html), [ASVspoof 2021](https://www.asvspoof.org/index2021.html) and optionally [ASVspoof 5](https://www.asvspoof.org/index2024.html). Audio and trained models are excluded from source control.

```sh
pip install -r requirements-ml.txt
python -m ml.prepare --layout 2019 --protocol LA/ASVspoof2019_LA_cm_protocols/ASVspoof2019.LA.cm.train.trn.txt --audio LA/ASVspoof2019_LA_train/flac --out train.csv
python -m ml.prepare --layout 2019 --protocol LA/ASVspoof2019_LA_cm_protocols/ASVspoof2019.LA.cm.dev.trl.txt --audio LA/ASVspoof2019_LA_dev/flac --out dev.csv
python -m ml.prepare --layout 2021 --protocol keys/LA/CM/trial_metadata.txt --audio ASVspoof2021_LA_eval/flac --phase eval --out test.csv
python -m ml.train --train train.csv --dev dev.csv --test test.csv --out models
```

For ASVspoof 5, pass `--layout 5 --columns SPEAKER RECORDING LABEL` (one-based integer column positions in the downloaded official metadata). Export the official train and development partitions separately. For extended training, append the official train manifest rows beneath the existing training header and the development rows beneath the development header. Keep evaluation data separate. Manifests require labels `bonafide` and `spoof`, converted to 0 and 1.

For consented Indian multilingual audio, create a CSV with the header `path,speaker,label,recording,audio_hash,language` and pass `--regional regional.csv`. Use consistent pseudonymous speaker IDs, source recording IDs, the SHA-256 digest of the file, and language tags such as `hi`, `en`, `hinglish`, `ta` or `te`. Use the same speaker and source recording IDs across datasets for any re-encoded copies. The trainer rejects overlap by speaker ID, recording ID and exact file hash across splits. It does not infer duplicated speakers or recordings under unrelated IDs. Use the official ASVspoof cross-release file maps for any additional cross-release material.

The trainer learns normalization from training examples, fits the SE-1D CNN using the official development split, saves the best checkpoint and reports accuracy, precision, recall, F1, confusion matrix, ROC-AUC and approximate EER. It can report per-language metrics when each language has both classes. It evaluates centered utterance excerpts. Production-style call inference aggregates rolling windows. No benchmark results are bundled.

## Enable model inference and calibration

Place the generated `detector.keras` and `normalization.npz` in `models/`. To enable speech-to-text, also place a converted multilingual faster-whisper checkpoint in `models/whisper-small/`. No automatic model downloads occur at runtime.

```sh
KAVACH_WHISPER_DIR=/models/whisper-small docker compose -f docker-compose.yml -f docker-compose.ml.yml up --build
```

Use an independently labeled call-level calibration split with CSV columns `context_score,acoustic_score,speaker_inconsistency,fraud`. Missing acoustic or speaker scores use blank cells. Fraud labels must be 0 or 1. Run `python -m ml.calibrate fusion.csv` and restart the server. Evaluate the fused score separately on held-out calls before relying on its calibration. Without these data, the displayed indicator is a heuristic.

## API

Interactive schema at [http://localhost:3000/docs](http://localhost:3000/docs).

| Method and path | Input | Result |
| --- | --- | --- |
| GET /api/health | None | Startup and model configuration status |
| GET /api/scenarios | None | Available fictional call fixtures |
| GET /api/scenarios/{id} | family, clone or bank | Labeled simulated result |
| POST /api/contacts/validate | JSON contacts array of name and phone objects | Normalized numbers, stored by the client |
| POST /api/analyze/text | JSON transcript | Multilingual transcript cues and risk |
| POST /api/analyze/audio | Multipart audio, optional transcript and profile_token | Transcript, acoustic windows, speaker inconsistency and fused guidance |
| POST /api/voice/register | Multipart audio and consent=true | Temporary random reference token |
| POST /api/voice/verify | Multipart audio and profile_token | Cosine similarity and identity_confirmed=false |
| DELETE /api/voice/{token} | Reference token | Removes temporary voice features |

Recordings are discarded after processing. The server does not maintain a recording library. In the native app, the recorder creates a temporary file and the upload code removes it on completion or failure. Treat voice reference tokens as private. Use fictional contacts during public demos.
