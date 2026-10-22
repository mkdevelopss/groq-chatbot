"""
Groq Chat — FastAPI backend.

Run from the project root:
    uvicorn backend.main:app --reload
Then open http://localhost:8000
"""

import json
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from groq import (
    APIConnectionError,
    APIStatusError,
    AsyncGroq,
    AuthenticationError,
    RateLimitError,
)
from pydantic import BaseModel, Field

from backend import db

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

# The model list is fetched live from Groq (GET /models), so retired models disappear
# automatically. These are used only if that call fails.
FALLBACK_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
FRIENDLY_LABELS = {
    "openai/gpt-oss-120b": "GPT-OSS 120B · smartest",
    "openai/gpt-oss-20b": "GPT-OSS 20B · fastest",
}
# Non-chat models (speech, TTS, safety classifiers) are hidden from the dropdown.
NON_CHAT_KEYWORDS = ("whisper", "tts", "orpheus", "guard", "safeguard", "distil")
MODELS_CACHE_SECONDS = 600
DEFAULT_MODEL = os.getenv("DEFAULT_MODEL", "openai/gpt-oss-120b")
DEFAULT_SYSTEM_PROMPT = (
    "You are a friendly, knowledgeable assistant. Answer clearly and concisely. "
    "Use markdown formatting and fenced code blocks (with the language name) when helpful."
)
HISTORY_LIMIT = 20  # messages of context sent to the model (keeps you under free-tier token limits)
MAX_REPLY_TOKENS = 4096  # reasoning models (GPT-OSS) spend some tokens thinking before answering

app = FastAPI(title="Groq Chat")
db.init_db()

_client: AsyncGroq | None = None


def get_client() -> AsyncGroq | None:
    global _client
    key = os.getenv("GROQ_API_KEY", "").strip()
    if not key or key == "your-groq-api-key-here":
        return None
    if _client is None:
        _client = AsyncGroq(api_key=key)
    return _client


_models_cache: dict = {"ids": [], "at": 0.0}


async def available_models() -> list[str]:
    """Chat models currently available to this API key (cached for 10 minutes)."""
    if _models_cache["ids"] and time.time() - _models_cache["at"] < MODELS_CACHE_SECONDS:
        return _models_cache["ids"]
    client = get_client()
    if client is None:
        return FALLBACK_MODELS
    try:
        result = await client.models.list()
        ids = sorted(
            m.id
            for m in result.data
            if getattr(m, "active", True) is not False
            and not any(k in m.id.lower() for k in NON_CHAT_KEYWORDS)
        )
    except Exception:  # network/auth problem — fall back, the chat call will report the real error
        return FALLBACK_MODELS
    if not ids:
        return FALLBACK_MODELS
    _models_cache.update(ids=ids, at=time.time())
    return ids


def label_for(model_id: str) -> str:
    return FRIENDLY_LABELS.get(model_id, model_id)


# ---------------- Schemas ----------------
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    conversation_id: str | None = None
    model: str = DEFAULT_MODEL
    system_prompt: str | None = Field(default=None, max_length=4000)
    temperature: float = Field(default=0.7, ge=0, le=2)


class RenameRequest(BaseModel):
    title: str = Field(min_length=1, max_length=100)


def sse(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


def make_title(text: str) -> str:
    title = " ".join(text.split())
    return title[:48] + "…" if len(title) > 48 else title


# ---------------- API routes ----------------
@app.get("/api/health")
def health():
    return {"ok": True, "has_key": get_client() is not None}


@app.get("/api/models")
async def models():
    ids = await available_models()
    # Put the default model first in the dropdown.
    default = next((m for m in (DEFAULT_MODEL, *FALLBACK_MODELS) if m in ids), ids[0])
    ids = [default] + [m for m in ids if m != default]
    return {"models": [{"id": m, "label": label_for(m)} for m in ids], "default": default}


@app.get("/api/conversations")
def list_conversations():
    return db.list_conversations()


@app.get("/api/conversations/{cid}")
def get_conversation(cid: str):
    conv = db.get_conversation(cid)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    return {**conv, "messages": db.get_messages(cid)}


@app.patch("/api/conversations/{cid}")
def rename_conversation(cid: str, body: RenameRequest):
    if not db.rename_conversation(cid, body.title.strip()):
        raise HTTPException(404, "Conversation not found")
    return {"ok": True}


@app.delete("/api/conversations/{cid}")
def delete_conversation(cid: str):
    if not db.delete_conversation(cid):
        raise HTTPException(404, "Conversation not found")
    return {"ok": True}


@app.post("/api/chat")
async def chat(req: ChatRequest):
    if req.model not in await available_models():
        raise HTTPException(400, f"Model '{req.model}' is not available. Refresh the page to load the current model list.")
    text = req.message.strip()
    if not text:
        raise HTTPException(400, "Message is empty")

    if req.conversation_id:
        conv = db.get_conversation(req.conversation_id)
        if not conv:
            raise HTTPException(404, "Conversation not found")
    else:
        conv = db.create_conversation(make_title(text), req.model)
    cid = conv["id"]

    db.add_message(cid, "user", text)
    history = db.get_messages(cid, limit=HISTORY_LIMIT)
    messages = [{"role": "system", "content": (req.system_prompt or "").strip() or DEFAULT_SYSTEM_PROMPT}]
    messages += [{"role": m["role"], "content": m["content"]} for m in history]

    async def event_stream():
        yield sse({"type": "meta", "conversation_id": cid, "title": conv["title"]})

        client = get_client()
        if client is None:
            yield sse({"type": "error", "message": "GROQ_API_KEY is not set. Add it to the .env file and restart the server."})
            db.touch(cid, req.model)
            return

        reply: list[str] = []
        try:
            stream = await client.chat.completions.create(
                model=req.model,
                messages=messages,
                temperature=req.temperature,
                max_completion_tokens=MAX_REPLY_TOKENS,
                stream=True,
            )
            async for chunk in stream:
                delta = chunk.choices[0].delta.content if chunk.choices else None
                if delta:
                    reply.append(delta)
                    yield sse({"type": "delta", "content": delta})
            yield sse({"type": "done"})
        except AuthenticationError:
            yield sse({"type": "error", "message": "Invalid Groq API key. Check GROQ_API_KEY in your .env file."})
        except RateLimitError:
            yield sse({"type": "error", "message": "Free-tier rate limit reached. Wait a minute, or switch to a smaller model in the dropdown."})
        except APIConnectionError:
            yield sse({"type": "error", "message": "Could not reach Groq. Check your internet connection."})
        except APIStatusError as e:
            if e.status_code == 404:
                _models_cache["ids"] = []  # model was retired — reload the list next time
                yield sse({"type": "error", "message": f"Model '{req.model}' is no longer available on Groq. Refresh the page and pick another model."})
                return
            yield sse({"type": "error", "message": f"Groq error {e.status_code}: {e.message}"})
        finally:
            # Runs even if the user presses Stop, so partial replies are saved too.
            if reply:
                db.add_message(cid, "assistant", "".join(reply))
            db.touch(cid, req.model)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------------- Frontend ----------------
# Mounted last so /api/* routes take priority.
app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
