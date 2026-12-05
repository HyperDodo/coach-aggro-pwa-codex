const assert = require("node:assert/strict");
const { appendFileSync } = require("node:fs");

const originalFetch = globalThis.fetch;
const auditPath = process.env.PAUZA_TEST_UPSTREAM_AUDIT;
const completionsEndpoints = new Set([
  "https://openrouter.ai/api/v1/chat/completions",
  "https://cheapai.io/v1/chat/completions",
  "https://api.routerhub.ai/v1/chat/completions",
  "https://llm.fixture.example/v1/subpath/chat/completions",
]);
const testKey = "fixture-secret-for-local-test";
const fixtureFailures = new Set();

function chatCompletion(content) {
  return Response.json({
    choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
  });
}

function getAnalysisTranscript(messages) {
  if (messages.length !== 2 || messages[1].role !== "user") {
    return null;
  }
  try {
    const data = JSON.parse(messages[1].content);
    return Array.isArray(data.messages) ? data.messages : null;
  } catch {
    return null;
  }
}

function waitForAbort(signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => resolve(chatCompletion("Поздняя реплика тестового собеседника.")),
      3500,
    );
    function aborted() {
      clearTimeout(timer);
      appendFileSync(auditPath, JSON.stringify({ model: "fixture-slow", action: "aborted" }) + "\n");
      reject(signal.reason);
    }
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
  });
}

globalThis.fetch = async (input, options) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!completionsEndpoints.has(url)) {
    const { hostname } = new URL(url, "http://localhost");
    if (hostname.endsWith(".fixture.example") || [...completionsEndpoints].some(
      (endpoint) => new URL(endpoint).hostname === hostname,
    )) {
      throw new Error("Unexpected fixture provider endpoint");
    }
    return originalFetch(input, options);
  }

  assert.ok(auditPath);
  assert.equal(options.method, "POST");
  assert.equal(options.redirect, "error");
  const headers = new Headers(options.headers);
  assert.equal(headers.get("authorization"), `Bearer ${testKey}`);
  assert.equal(headers.get("content-type"), "application/json");

  const { model, messages } = JSON.parse(options.body);
  assert.equal(typeof model, "string");
  assert.equal(messages[0].role, "system");
  assert.ok(messages[0].content.length > 10);
  const transcript = getAnalysisTranscript(messages);
  const action = transcript ? "analysis" : messages[0].content.startsWith("Ты проверяешь") ? "test" : "reply";
  appendFileSync(auditPath, JSON.stringify({ url, model, action, messages }) + "\n");

  if (model === "fixture-bad-auth") {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (model === "fixture-unknown-model") {
    return Response.json({ error: "model not found" }, { status: 404 });
  }
  const isSentReply = action === "reply" && messages.length > 2;
  if (model === "fixture-slow" && isSentReply) {
    return waitForAbort(options.signal);
  }
  if (model === "fixture-retry" && isSentReply && !fixtureFailures.has("reply")) {
    fixtureFailures.add("reply");
    return Response.json({ error: "too many requests" }, { status: 429 });
  }
  if (action === "test") {
    return chatCompletion("ОК");
  }
  if (action === "reply" && messages.length === 2) {
    return chatCompletion("Там и так всё есть. Зачем тебе отдельно?");
  }
  if (action === "reply") {
    return chatCompletion("Понял. Исправлю и пришлю сегодня.");
  }

  const sharpPhrase = "Сколько можно тупить?";
  const sharpQuote = transcript.some(
    ({ role, content }) => role === "user" && content.includes(sharpPhrase),
  ) ? sharpPhrase : null;
  const result = {
    whatWorked: "Понятно, какое действие нужно выполнить.",
    sharpQuote,
    whyItMatters: sharpQuote
      ? "Личный выпад отвлекает от исправления."
      : "Конкретный срок помогает договориться.",
    alternativeReply: "Пришли исправленный отчёт до 16:00.",
    nextFocus: "Сформулируйте действие и срок.",
  };
  if (model === "fixture-retry" && !fixtureFailures.has("analysis")) {
    fixtureFailures.add("analysis");
    result.sharpQuote = "Фразы нет среди ответов пользователя.";
  }
  return chatCompletion(JSON.stringify(result));
};
