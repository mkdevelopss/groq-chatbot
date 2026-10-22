"""SQLite storage for conversations and messages (no setup needed — file is created automatically)."""

import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "chat.db"


@contextmanager
def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with connect() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id         TEXT PRIMARY KEY,
                title      TEXT NOT NULL,
                model      TEXT NOT NULL,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                content         TEXT NOT NULL,
                created_at      REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
            """
        )


def create_conversation(title: str, model: str) -> dict:
    now = time.time()
    conv = {"id": uuid.uuid4().hex, "title": title, "model": model, "created_at": now, "updated_at": now}
    with connect() as c:
        c.execute(
            "INSERT INTO conversations (id, title, model, created_at, updated_at) VALUES (:id, :title, :model, :created_at, :updated_at)",
            conv,
        )
    return conv


def list_conversations() -> list[dict]:
    with connect() as c:
        rows = c.execute(
            "SELECT id, title, model, created_at, updated_at FROM conversations ORDER BY updated_at DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def get_conversation(cid: str) -> dict | None:
    with connect() as c:
        row = c.execute("SELECT * FROM conversations WHERE id = ?", (cid,)).fetchone()
    return dict(row) if row else None


def get_messages(cid: str, limit: int | None = None) -> list[dict]:
    """Return messages oldest-first. With `limit`, only the most recent N."""
    with connect() as c:
        if limit:
            rows = c.execute(
                "SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?",
                (cid, limit),
            ).fetchall()
            rows = list(reversed(rows))
        else:
            rows = c.execute(
                "SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id",
                (cid,),
            ).fetchall()
    return [dict(r) for r in rows]


def add_message(cid: str, role: str, content: str) -> None:
    with connect() as c:
        c.execute(
            "INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)",
            (cid, role, content, time.time()),
        )


def touch(cid: str, model: str) -> None:
    with connect() as c:
        c.execute("UPDATE conversations SET updated_at = ?, model = ? WHERE id = ?", (time.time(), model, cid))


def rename_conversation(cid: str, title: str) -> bool:
    with connect() as c:
        cur = c.execute("UPDATE conversations SET title = ? WHERE id = ?", (title, cid))
    return cur.rowcount > 0


def delete_conversation(cid: str) -> bool:
    with connect() as c:
        cur = c.execute("DELETE FROM conversations WHERE id = ?", (cid,))
    return cur.rowcount > 0
