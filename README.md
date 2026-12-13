# ⚡ Groq Chat — Full-Stack AI Chatbot

<!-- mk-tour -->
[![Groq Chat product tour](docs/walkthrough/tour.jpg)](https://muzammil-khalid.vercel.app/projects/groq-chatbot#walkthrough)

**[Watch the 20-second walkthrough](https://muzammil-khalid.vercel.app/projects/groq-chatbot#walkthrough)** · Sample data

### Find the conversation again

Edit a suggested prompt before sending. Search history by title, press Enter on a single match and use Escape to clear the search.

Search runs on the loaded conversation titles. Message generation requires the configured Groq provider.

<!-- /mk-tour -->

A ChatGPT-style chatbot using **Groq's free API**. The backend is FastAPI with SQLite, and the frontend is plain HTML, CSS and JavaScript (no build step needed).

## Features
- **Streaming replies.** Text appears token by token using Server-Sent Events.
- **Chat history saved in SQLite.** You can create, open, rename (double-click) and delete chats.
- **Multi-turn memory.** The last 20 messages are sent as context.
- **Model switcher.** Choose Llama 3.3 70B, Llama 3.1 8B, GPT-OSS 120B or GPT-OSS 20B.
- **Stop button.** Partial replies are still saved when you stop one.
- **Markdown rendering.** Code blocks get syntax highlighting and a copy button.
- **Settings.** Set a custom system prompt (the bot's personality) and the temperature.
- **Responsive layout.** Works on mobile, and switches between light and dark mode automatically.
- **Friendly errors.** Clear messages for a missing or invalid key, rate limits and network problems.

## Project structure
```
groq-chatbot/
├── backend/
│   ├── main.py        # FastAPI app: REST API + streaming chat endpoint
│   └── db.py          # SQLite storage (conversations + messages)
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── app.js         # UI logic + SSE stream reader
├── requirements.txt
└── .env.example
```

## Setup

1. **Get a free Groq API key.** Go to https://console.groq.com/keys, sign up and click **Create API Key**. No credit card is needed.
2. **Install the dependencies.**
   ```bash
   python -m venv venv
   venv\Scripts\activate          # Windows
   # source venv/bin/activate     # Mac/Linux
   pip install -r requirements.txt
   ```
3. **Add your key.** Copy `.env.example` to `.env` and paste your key:
   ```
   GROQ_API_KEY=gsk_...
   ```
4. **Run the server** from the project root:
   ```bash
   uvicorn backend.main:app --reload
   ```
   Then open **http://localhost:8000**. Interactive API docs are at http://localhost:8000/docs.

## API endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server status and whether the API key is set |
| GET | `/api/models` | Available models |
| GET | `/api/conversations` | List chats |
| GET | `/api/conversations/{id}` | One chat with its messages |
| PATCH | `/api/conversations/{id}` | Rename a chat |
| DELETE | `/api/conversations/{id}` | Delete a chat |
| POST | `/api/chat` | Send a message (streams the reply as SSE) |

## Free-tier notes
- Limits apply per organization, for example 30 requests per minute. **Llama 3.1 8B** has the highest daily allowance, so switch to it if you hit a rate limit.
- Never commit `.env`. It is already listed in `.gitignore`.

## Ideas to extend
- User login with JWT, so each user sees only their own chats
- Upload a PDF and chat with it (RAG with embeddings and ChromaDB)
- Swap SQLite for PostgreSQL and deploy on Render or Railway
- Rebuild the frontend in React or Next.js
