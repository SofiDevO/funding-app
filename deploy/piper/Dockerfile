FROM python:3.12-slim

ENV ORT_DISABLE_TELEMETRY=1 \
    PYTHONUNBUFFERED=1

RUN pip install --no-cache-dir "piper-tts[http]==1.9.0" flask

WORKDIR /app
COPY app.py ./app.py
RUN python -m piper_tts.download_voices es_MX-ald-medium --data-dir /app/voices \
    && python -m piper_tts.download_voices es_MX-claude-high --data-dir /app/voices \
    && python -m piper_tts.download_voices es_ES-davefx-medium --data-dir /app/voices \
    && python -m piper_tts.download_voices es_ES-sharvard-medium --data-dir /app/voices

EXPOSE 5001
CMD ["python", "app.py"]
