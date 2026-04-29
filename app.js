const STORAGE_KEY = "qwen_multi_turn_messages";
const DEFAULT_ENDPOINT =
  "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";

const refs = {
  apiKey: document.querySelector("#apiKeyInput"),
  endpoint: document.querySelector("#endpointInput"),
  model: document.querySelector("#modelInput"),
  systemPrompt: document.querySelector("#systemPromptInput"),
  form: document.querySelector("#chatForm"),
  input: document.querySelector("#userInput"),
  send: document.querySelector("#sendBtn"),
  clear: document.querySelector("#clearBtn"),
  list: document.querySelector("#messageList"),
  error: document.querySelector("#errorBox"),
  loading: document.querySelector("#loadingIndicator"),
  status: document.querySelector("#statusPill"),
  roundCount: document.querySelector("#roundCount"),
  historyCount: document.querySelector("#historyCount"),
};

let messages = loadMessages();
let isSending = false;

render();
syncStatus();
resizeInput();

refs.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSending) return;

  const content = refs.input.value.trim();
  if (!content) {
    showError("请输入问题后再发送。");
    refs.input.focus();
    return;
  }

  const apiKey = refs.apiKey.value.trim();
  if (!apiKey) {
    showError("请先填写阿里云百炼 API Key。Key 只会用于本次浏览器请求，不会写入代码或本地存储。");
    refs.apiKey.focus();
    return;
  }

  const endpoint = normalizeEndpoint(refs.endpoint.value);
  const model = refs.model.value.trim() || "qwen3.6-plus";

  clearError();
  setSending(true);

  const userMessage = {
    role: "user",
    content,
  };

  messages.push(userMessage);
  refs.input.value = "";
  resizeInput();
  persistMessages();
  render();

  try {
    const assistantMessage = await requestModel({
      apiKey,
      endpoint,
      model,
      messages: buildRequestMessages(),
    });

    messages.push({
      role: "assistant",
      content: assistantMessage,
    });
    persistMessages();
    render();
  } catch (error) {
    showError(getReadableError(error));
  } finally {
    setSending(false);
  }
});

refs.clear.addEventListener("click", () => {
  messages = [];
  sessionStorage.removeItem(STORAGE_KEY);
  clearError();
  render();
});

refs.apiKey.addEventListener("input", syncStatus);
refs.endpoint.addEventListener("input", syncStatus);
refs.model.addEventListener("input", syncStatus);
refs.input.addEventListener("input", resizeInput);
window.addEventListener("resize", resizeInput);

function buildRequestMessages() {
  const systemPrompt = refs.systemPrompt.value.trim();
  const requestMessages = [];

  if (systemPrompt) {
    requestMessages.push({
      role: "system",
      content: systemPrompt,
    });
  }

  return requestMessages.concat(messages);
}

async function requestModel({ apiKey, endpoint, model, messages }) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.7,
      stream: false,
    }),
  });

  const text = await response.text();
  let payload = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }

  if (!response.ok) {
    const detail =
      payload?.error?.message ||
      payload?.message ||
      payload?.raw ||
      `${response.status} ${response.statusText}`;
    throw new Error(detail);
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("模型接口返回为空，请检查模型 ID、接口地址和账号权限。");
  }

  return content.trim();
}

function render() {
  renderMessages();
  refs.roundCount.textContent = String(countRounds());
  refs.historyCount.textContent = String(messages.length);
}

function renderMessages() {
  refs.list.innerHTML = "";

  if (messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `
      <div class="empty-card">
        <strong>开始一次连续对话</strong>
        <span>示例：先让助手制定计划，再继续要求“更简短”“加入时间表”“换成表格”。模型会收到完整历史上下文。</span>
      </div>
    `;
    refs.list.appendChild(empty);
    return;
  }

  for (const message of messages) {
    refs.list.appendChild(createMessageNode(message));
  }

  refs.list.scrollTop = refs.list.scrollHeight;
}

function createMessageNode(message) {
  const wrapper = document.createElement("article");
  wrapper.className = `message ${message.role}`;

  const role = document.createElement("div");
  role.className = "message-role";
  role.textContent = message.role === "user" ? "你" : "Qwen";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.textContent = message.content;

  wrapper.append(role, bubble);
  return wrapper;
}

function countRounds() {
  return messages.filter((message) => message.role === "user").length;
}

function setSending(value) {
  isSending = value;
  refs.send.disabled = value;
  refs.input.disabled = value;
  refs.loading.classList.toggle("is-hidden", !value);
  refs.status.textContent = value ? "生成中" : getReadyText();
  refs.status.classList.toggle("is-ready", !value && Boolean(refs.apiKey.value.trim()));
  refs.status.classList.toggle("is-error", false);
}

function syncStatus() {
  if (isSending) return;
  refs.status.textContent = getReadyText();
  refs.status.classList.toggle("is-ready", Boolean(refs.apiKey.value.trim()));
  refs.status.classList.toggle("is-error", false);
}

function getReadyText() {
  if (!refs.apiKey.value.trim()) return "待配置";
  if (!refs.endpoint.value.trim()) return "缺少接口";
  if (!refs.model.value.trim()) return "缺少模型";
  return "已就绪";
}

function showError(message) {
  refs.error.textContent = message;
  refs.error.classList.remove("is-hidden");
  refs.status.textContent = "出错";
  refs.status.classList.add("is-error");
  refs.status.classList.remove("is-ready");
}

function clearError() {
  refs.error.textContent = "";
  refs.error.classList.add("is-hidden");
  syncStatus();
}

function getReadableError(error) {
  if (error instanceof TypeError) {
    return "请求没有成功发出，可能是网络、HTTPS、浏览器跨域限制或接口地址不正确。请确认页面通过 HTTPS 打开，并检查阿里云百炼接口地址。";
  }

  return error?.message || "请求失败，请稍后重试。";
}

function normalizeEndpoint(value) {
  const endpoint = value.trim();
  return endpoint || DEFAULT_ENDPOINT;
}

function resizeInput() {
  const maxHeight = window.matchMedia("(max-width: 640px)").matches ? 144 : 172;
  refs.input.style.height = "auto";
  const nextHeight = Math.min(refs.input.scrollHeight, maxHeight);
  refs.input.style.height = `${nextHeight}px`;
  refs.input.classList.toggle("is-scrollable", refs.input.scrollHeight > maxHeight);
}

function loadMessages() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string"
    );
  } catch {
    return [];
  }
}

function persistMessages() {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
}
