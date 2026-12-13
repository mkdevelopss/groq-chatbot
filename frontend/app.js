// Groq Chat — frontend (vanilla JS, no build step)
const API = "/api";
const $ = (s) => document.querySelector(s);

const els = {
  sidebar: $("#sidebar"), scrim: $("#scrim"), menu: $("#menu-btn"),
  convList: $("#conv-list"), newChat: $("#new-chat"),
  chat: $("#chat"), empty: $("#empty"), messages: $("#messages"),
  form: $("#composer"), input: $("#input"), send: $("#send"), stop: $("#stop"),
  model: $("#model"), title: $("#chat-title"), keyWarning: $("#key-warning"),
  settingsBtn: $("#settings-btn"), settings: $("#settings"),
  sysPrompt: $("#system-prompt"), temp: $("#temperature"), tempVal: $("#temp-val"),
};

const state = { convId: null, streaming: false, controller: null };

// localStorage can throw (private mode etc.) — never let that break the app.
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

const TRASH = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>';

// ---------- Markdown ----------
marked.setOptions({ gfm: true, breaks: true });
const md = (text) => DOMPurify.sanitize(marked.parse(text || ""));

function enhanceCode(root) {
  root.querySelectorAll("pre code").forEach((code) => {
    if (code.dataset.done) return;
    code.dataset.done = "1";
    hljs.highlightElement(code);
    const btn = document.createElement("button");
    btn.className = "copy";
    btn.type = "button";
    btn.textContent = "Copy";
    btn.onclick = async () => {
      try { await navigator.clipboard.writeText(code.innerText); btn.textContent = "Copied!"; }
      catch { btn.textContent = "Failed"; }
      setTimeout(() => (btn.textContent = "Copy"), 1200);
    };
    code.parentElement.appendChild(btn);
  });
}

// ---------- Rendering ----------
function scrollDown() { els.chat.scrollTop = els.chat.scrollHeight; }

const saveChat = $("#save-chat");
saveChat.onclick = () => {
  if (state.streaming) return;
  const messages = [...els.messages.querySelectorAll(".msg")].map(row =>
    (row.classList.contains("user") ? "You" : "Assistant") + "\n" + row.querySelector(".bubble").innerText.trim());
  if (!messages.length) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([messages.join("\n\n")], {type:"text/plain;charset=utf-8"}));
  link.download = "transcript.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
function clearMessages() {
  saveChat.disabled = true;
  els.messages.innerHTML = "";
  els.empty.hidden = false;
}

function addMessage(role, content = "") {
  els.empty.hidden = true;
  const row = document.createElement("div");
  row.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (role === "user") {
    bubble.textContent = content;
  } else {
    bubble.innerHTML = md(content);
    enhanceCode(bubble);
  }
  row.appendChild(bubble);
  els.messages.appendChild(row);
  saveChat.disabled = state.streaming;
  scrollDown();
  return bubble;
}

function showError(bubble, message) {
  const div = document.createElement("div");
  div.className = "error";
  div.textContent = message;
  bubble.appendChild(div);
  scrollDown();
}

function setStreaming(on) {
  state.streaming = on;
  saveChat.disabled = on || !els.messages.childElementCount;
  els.send.hidden = on;
  els.stop.hidden = !on;
  updateSendButton();
}

function updateSendButton() {
  els.send.disabled = !els.input.value.trim() || state.streaming;
}

function autoGrow() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 200) + "px";
}

// ---------- Sidebar ----------
function openSidebar() { els.sidebar.classList.add("open"); els.scrim.classList.add("show"); }
function closeSidebar() { els.sidebar.classList.remove("open"); els.scrim.classList.remove("show"); }

const historyFilter = $("#history-filter");
function filterHistory() {
  const query = historyFilter.value.trim().toLocaleLowerCase();
  const rows = els.convList.querySelectorAll(".conv");
  let matches = 0;
  for (const row of rows) {
    row.hidden = !row.querySelector(".conv-title").textContent.toLocaleLowerCase().includes(query);
    if (!row.hidden) matches++;
  }
  $("#history-count").textContent = query && matches ? matches + (matches === 1 ? " match · Enter to open" : " matches") : "";
  $("#history-count").hidden = !query || !matches;
  $("#no-results").hidden = !rows.length || matches > 0;
}
historyFilter.addEventListener("input", filterHistory);
historyFilter.addEventListener("keydown", event => {
  if (event.key === "Enter" && historyFilter.value.trim() && !event.isComposing) {
    const matches = els.convList.querySelectorAll(".conv:not([hidden])");
    if (matches.length === 1) { event.preventDefault(); matches[0].click(); }
  }
  if (event.key === "Escape") {
    historyFilter.value = "";
    filterHistory();
  }
});

async function loadConversations() {
  let list = [];
  try { list = await (await fetch(`${API}/conversations`)).json(); } catch { /* server offline */ }
  els.convList.innerHTML = "";
  if (!list.length) {
    filterHistory();
    els.convList.innerHTML = '<p class="empty-list">No chats yet</p>';
    return;
  }
  for (const c of list) {
    const item = document.createElement("div");
    item.className = "conv" + (c.id === state.convId ? " active" : "");
    item.title = "Click to open · double-click to rename";

    const title = document.createElement("span");
    title.className = "conv-title";
    title.textContent = c.title;

    const del = document.createElement("button");
    del.className = "icon-btn del";
    del.title = "Delete chat";
    del.innerHTML = TRASH;
    del.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete "${c.title}"?`)) return;
      await fetch(`${API}/conversations/${c.id}`, { method: "DELETE" });
      if (c.id === state.convId) newChat();
      loadConversations();
    };

    item.onclick = () => openConversation(c.id);
    item.ondblclick = async () => {
      const name = prompt("Rename chat", c.title);
      if (!name || !name.trim()) return;
      await fetch(`${API}/conversations/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: name.trim().slice(0, 100) }),
      });
      if (c.id === state.convId) els.title.textContent = name.trim();
      loadConversations();
    };

    item.append(title, del);
    els.convList.appendChild(item);
  }
  filterHistory();
}

async function openConversation(id) {
  if (state.streaming) return;
  const res = await fetch(`${API}/conversations/${id}`);
  if (!res.ok) return loadConversations();
  const data = await res.json();
  state.convId = id;
  clearMessages();
  data.messages.forEach((m) => addMessage(m.role, m.content));
  els.title.textContent = data.title;
  if ([...els.model.options].some((o) => o.value === data.model)) els.model.value = data.model;
  loadConversations();
  closeSidebar();
}

function newChat() {
  historyFilter.value = "";
  if (state.streaming) state.controller?.abort();
  state.convId = null;
  els.title.textContent = "New chat";
  clearMessages();
  loadConversations();
  closeSidebar();
  els.input.focus();
}

// ---------- Chat ----------
async function sendMessage(raw) {
  const text = raw.trim();
  if (!text || state.streaming) return;

  addMessage("user", text);
  els.input.value = "";
  autoGrow();

  const bubble = addMessage("assistant");
  bubble.classList.add("typing");
  setStreaming(true);
  state.controller = new AbortController();
  let reply = "";

  try {
    const res = await fetch(`${API}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: state.controller.signal,
      body: JSON.stringify({
        message: text,
        conversation_id: state.convId,
        model: els.model.value,
        system_prompt: els.sysPrompt.value.trim() || null,
        temperature: parseFloat(els.temp.value),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(typeof err.detail === "string" ? err.detail : `Server error (${res.status})`);
    }

    // Read the Server-Sent Events stream: "data: {...}\n\n"
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 2);
        if (!line.startsWith("data:")) continue;
        const ev = JSON.parse(line.slice(5));

        if (ev.type === "meta") {
          const isNew = !state.convId;
          state.convId = ev.conversation_id;
          els.title.textContent = ev.title;
          if (isNew) loadConversations();
        } else if (ev.type === "delta") {
          reply += ev.content;
          bubble.classList.remove("typing");
          bubble.innerHTML = md(reply);
          scrollDown();
        } else if (ev.type === "error") {
          bubble.classList.remove("typing");
          showError(bubble, ev.message);
        }
      }
    }
  } catch (e) {
    bubble.classList.remove("typing");
    if (e.name === "AbortError") {
      if (!reply) bubble.innerHTML = md("_Stopped._");
    } else {
      showError(bubble, e.message || "Network error — is the server running?");
    }
  } finally {
    bubble.classList.remove("typing");
    if (reply) enhanceCode(bubble);
    setStreaming(false);
    state.controller = null;
    loadConversations(); // refresh order (most recent first)
  }
}

// ---------- Setup ----------
async function init() {
  // Models
  try {
    const { models, default: def } = await (await fetch(`${API}/models`)).json();
    for (const m of models) els.model.add(new Option(m.label, m.id));
    const saved = store.get("model", def);
    els.model.value = models.some((m) => m.id === saved) ? saved : def;
  } catch {
    els.model.add(new Option("Server offline", ""));
  }

  // API key check
  try {
    const health = await (await fetch(`${API}/health`)).json();
    els.keyWarning.hidden = health.has_key;
  } catch { /* ignore */ }

  // Settings
  els.sysPrompt.value = store.get("systemPrompt", "");
  els.temp.value = store.get("temperature", 0.7);
  els.tempVal.textContent = els.temp.value;

  loadConversations();
  updateSendButton();
  els.input.focus();
}

els.form.addEventListener("submit", (e) => { e.preventDefault(); sendMessage(els.input.value); });
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendMessage(els.input.value);
  }
});
els.input.addEventListener("input", () => { if(!els.input.value) document.getElementById("prompt-guide").hidden = true; autoGrow(); updateSendButton(); });
els.stop.addEventListener("click", () => state.controller?.abort());
els.newChat.addEventListener("click", newChat);
els.menu.addEventListener("click", openSidebar);
els.scrim.addEventListener("click", closeSidebar);
els.model.addEventListener("change", () => store.set("model", els.model.value));
els.settingsBtn.addEventListener("click", () => els.settings.showModal());
els.sysPrompt.addEventListener("input", () => store.set("systemPrompt", els.sysPrompt.value));
els.temp.addEventListener("input", () => {
  els.tempVal.textContent = els.temp.value;
  store.set("temperature", parseFloat(els.temp.value));
});
document.querySelectorAll(".chip").forEach((chip) =>
  chip.addEventListener("click", () => {
    const draft = els.input.value.trimEnd();
    const prompt = chip.dataset.prompt;
    document.getElementById("prompt-guide").hidden = false;
    if (!draft.endsWith(prompt)) els.input.value = draft ? draft + "\n" + prompt : prompt;
    els.input.dispatchEvent(new Event("input"));
    els.input.focus();
    els.input.setSelectionRange(els.input.value.length, els.input.value.length);
  })
);

init();
