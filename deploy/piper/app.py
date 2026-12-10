"""Local Piper TTS endpoint for the OBS overlay.

Runs on the home server (started/stopped manually, see start.sh/stop.sh).
The browser overlay calls POST /tts from its own origin, so every response
carries CORS headers and the private-network grant Chromium requires for
loopback/LAN requests. Synthesis is serialized: one alert at a time.
"""

import io
import hmac
import os
import threading
import wave

from flask import Flask, Response, jsonify, request
from piper_tts import PiperVoice

MODEL_PATH = os.environ.get(
    "MODEL_PATH",
    os.path.join(os.path.dirname(__file__), "voices", "es_MX-ald-medium.onnx"),
)
ALLOWED_ORIGINS = {
    origin.strip()
    for origin in os.environ.get(
        "ALLOWED_ORIGINS",
        "https://funding.sofidev.top,http://localhost:4321,http://127.0.0.1:4321",
    ).split(",")
    if origin.strip()
}
MAX_CHARS = 1000
# The tunnel hostname is public, so synthesis requires the same shared token
# the overlay already carries. Expected via the server-side .env file.
OBS_SECRET_TOKEN = os.environ.get("OBS_SECRET_TOKEN", "")

voice = PiperVoice.load(MODEL_PATH)
synthesis_lock = threading.Lock()

app = Flask(__name__)


@app.after_request
def add_cors_headers(response: Response) -> Response:
    origin = request.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    response.headers["Vary"] = "Origin"
    return response


@app.get("/health")
def health() -> Response:
    return jsonify(ok=True, voice=os.path.basename(MODEL_PATH))


@app.post("/tts")
def synthesize() -> Response:
    if not OBS_SECRET_TOKEN:
        return jsonify(error="tts auth is not configured"), 503

    authorization = request.headers.get("Authorization", "")
    presented = authorization[len("Bearer ") :].strip() if authorization.startswith("Bearer ") else ""
    if not hmac.compare_digest(presented, OBS_SECRET_TOKEN):
        return jsonify(error="unauthorized"), 401

    payload = request.get_json(silent=True) or {}
    text = payload.get("text")
    if not isinstance(text, str) or not text.strip():
        return jsonify(error="text is required"), 400
    if len(text) > MAX_CHARS:
        return jsonify(error="text is too long"), 400

    buffer = io.BytesIO()
    with synthesis_lock:
        with wave.open(buffer, "wb") as wav_file:
            voice.synthesize_wav(text.strip(), wav_file)

    return Response(buffer.getvalue(), mimetype="audio/wav")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5001")), threaded=True)
