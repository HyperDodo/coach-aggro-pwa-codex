import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const workdir = fileURLToPath(new URL("../", import.meta.url));
const preload = fileURLToPath(new URL("./mock-upstream.cjs", import.meta.url));
const port = process.env.PAUZA_TEST_PORT ?? "3097";
const origin = `http://127.0.0.1:${port}`;
const fixtureBaseURL = "https://llm.fixture.example/v1/subpath";
const fixtureKey = "fixture-secret-for-local-test";
const privateDraft = "Черновик, который должен остаться только в этой вкладке.";
const firmReply = "Пришли исправленный отчёт до 16:00";
const sharpReply = "Сколько можно тупить? Переделай";
const mockReply = "Понял. Исправлю и пришлю сегодня.";
const scenario = {
  title: "Не тот результат",
  role: "Коллега",
  context: "Получен неполный отчёт, хотя договорились о полной версии.",
  difficulty: "medium",
};
const opening = { role: "assistant", content: "Там же всё видно. Зачем тебе отдельно?" };
let directory;
let auditPath;
let server;
let browser;
let logs = "";

function button(page, title) {
  return page.getByRole("button", { name: title, exact: true });
}

function responseField(page) {
  return page.getByRole("textbox", { name: "Ваш ответ", exact: true });
}

async function eventually(predicate, description, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(50);
  }
  assert.fail(description);
}

async function audit() {
  const records = await readFile(auditPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  return records.trim() ? records.trim().split("\n").map((line) => JSON.parse(line)) : [];
}

async function postLLM(action, connection, messages) {
  const response = await fetch(`${origin}/api/llm`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, connection, scenario, messages }),
  });
  return { status: response.status, ...await response.json() };
}

async function withPage(options, run) {
  const context = await browser.newContext(options);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(origin);
    await run(page);
  } finally {
    await context.close();
  }
}

async function completeDemo(page, expectedTurns, draft) {
  const review = page.getByTestId("review-screen");
  const toReview = button(page, "К разбору");
  const assistant = page.getByTestId("assistant-message");
  if (draft) {
    await responseField(page).fill(draft);
    await button(page, "Сохранить первый импульс").click();
    assert.equal(await responseField(page).inputValue(), draft);
  }

  let sent = 0;
  for (const reply of [
    "Пришлите эти файлы отдельно, пожалуйста.",
    "Мне нужны исходники для следующего шага.",
    "Пришлите их к 16:00. На этом закончим.",
  ]) {
    if (await toReview.isVisible()) break;
    const assistantCount = await assistant.count();
    await responseField(page).fill(reply);
    await button(page, "Отправить").click();
    sent += 1;
    await eventually(
      async () => await assistant.count() > assistantCount,
      "The demo should respond after each sent message",
    );
  }
  assert.equal(sent, expectedTurns);
  assert.equal(await assistant.count(), expectedTurns + 1);
  assert.ok(await assistant.last().isVisible(), "The final reply should remain visible before review");
  assert.equal(await review.count(), 0);
  await toReview.click();
  await review.waitFor({ state: "visible" });
}

async function configureCustom(page, model) {
  await button(page, "Настройки").click();
  await page.getByLabel("Провайдер", { exact: true }).selectOption("custom");
  await page.getByLabel("Base URL", { exact: true }).fill(fixtureBaseURL);
  const key = page.getByLabel("API-ключ", { exact: true });
  assert.equal(await key.getAttribute("type"), "password");
  await key.fill(fixtureKey);
  await page.getByLabel("ID модели", { exact: true }).fill(model);
  await button(page, "Проверить подключение").click();
  await page.getByTestId("connection-feedback").getByText("Подключение работает.").waitFor();
  await button(page, "Готово").click();
  const useModel = button(page, "С моделью");
  if (await useModel.getAttribute("aria-pressed") !== "true") {
    await useModel.click();
  }
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "pauza-browser-"));
  auditPath = join(directory, "upstream.jsonl");
  server = spawn(process.execPath, [
    require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", port,
  ], {
    cwd: workdir,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      LLM_ALLOWED_BASE_URLS: fixtureBaseURL,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require=${preload}`].filter(Boolean).join(" "),
      PAUZA_TEST_UPSTREAM_AUDIT: auditPath,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { logs += chunk; });
  server.stderr.on("data", (chunk) => { logs += chunk; });
  await eventually(async () => {
    assert.equal(server.exitCode, null, logs);
    try {
      return (await fetch(origin, { signal: AbortSignal.timeout(500) })).ok;
    } catch {
      return false;
    }
  }, "The production server did not start. Run npm run build before these tests.", 10000);
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
});

after(async () => {
  try {
    await browser?.close();
    if (server && server.exitCode === null) {
      const exited = new Promise((resolve) => server.once("exit", resolve));
      server.kill();
      await exited;
    }
    assert.ok(!logs.includes(fixtureKey), "The application server logged the key");
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

test("demo training runs end to end and launches mobile check on a new scenario", async () => {
  await withPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, async (page) => {
    const calls = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/llm")) calls.push(request);
    });
    await button(page, "Начать раунд").click();
    const openingLine = await page.getByTestId("assistant-message").first().innerText();
    await button(page, "Пауза").click();
    await page.getByRole("timer", { name: "Осталось 10 секунд" }).waitFor();
    await page.getByRole("timer", { name: "Осталось 9 секунд" }).waitFor();
    await button(page, "Закончить паузу").click();
    await completeDemo(page, 3, privateDraft);
    await page.getByText(privateDraft, { exact: true }).waitFor();
    await page.getByTestId("reply-comparison").first()
      .getByText("Пришлите эти файлы отдельно, пожалуйста.", { exact: true }).waitFor();
    await page.getByText(/Время до отправки/i).first().waitFor();
    await page.getByText("использована", { exact: true }).waitFor();
    const intensity = page.getByRole("group", { name: "Желание ответить резко, от 0 до 10" });
    await button(intensity, "7").click();
    assert.equal(await button(intensity, "7").getAttribute("aria-pressed"), "true");
    await button(page, "Пройти проверку").click();
    if (await page.getByTestId("start-screen").isVisible()) {
      await button(page, "Начать раунд").click();
    }
    const check = page.getByTestId("chat-screen");
    await check.waitFor({ state: "visible" });
    assert.notEqual(await page.getByTestId("assistant-message").first().innerText(), openingLine);
    await check.getByRole("heading", { name: "Отчёт не по шаблону" }).waitFor();
    await check.getByText(/Средняя сложность/i).waitFor();
    assert.equal(await button(page, "Пауза").count(), 0);
    assert.equal(await button(page, "Сохранить первый импульс").count(), 0);
    assert.equal(await page.getByTestId("review-screen").count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await completeDemo(page, 2);
    assert.equal(calls.length, 0);
  });
});

test("each preset and the allowlisted custom URL use the correct completion endpoint", async () => {
  const available = [
    ["openrouter", undefined, "https://openrouter.ai/api/v1/chat/completions"],
    ["cheapai", undefined, "https://cheapai.io/v1/chat/completions"],
    ["routerhub", undefined, "https://api.routerhub.ai/v1/chat/completions"],
    ["custom", fixtureBaseURL, `${fixtureBaseURL}/chat/completions`],
  ];
  for (const [provider, baseURL, expected] of available) {
    const result = await postLLM("test", { provider, apiKey: fixtureKey, model: "fixture-connect", baseURL });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal((await audit()).at(-1).url, expected);
    assert.equal((await audit()).at(-1).action, "test");
  }
  const acceptedCount = (await audit()).length;
  for (const baseURL of [
    "https://not-listed.fixture.example/v1",
    "http://llm.fixture.example/v1/subpath",
    `${fixtureBaseURL}/different-path`,
  ]) {
    const result = await postLLM("test", { provider: "custom", apiKey: fixtureKey, model: "fixture-connect", baseURL });
    assert.equal(result.ok, false);
  }
  assert.equal((await audit()).length, acceptedCount);
});

test("provider auth and model errors are reported without echoing credentials", async () => {
  for (const [model, status] of [["fixture-bad-auth", 401], ["fixture-unknown-model", 422]]) {
    const result = await postLLM("test", { provider: "openrouter", apiKey: fixtureKey, model });
    assert.equal(result.ok, false);
    assert.equal(result.status, status);
    assert.equal(typeof result.error, "string");
    assert.ok(!result.error.includes(fixtureKey));
  }
});

test("a custom situation reaches the provider, and stopping without a sent response skips assessment", async () => {
  await withPage({}, async (page) => {
    const customContext = "Мы договорились с другом о планах. Он отмахнулся от просьбы предупредить заранее.";
    await configureCustom(page, "fixture-case");
    await button(page, "Личные").click();
    await button(page, "Свой случай").click();
    await page.getByLabel("Опишите свой случай", { exact: true }).fill(customContext);
    await button(page, "Начать раунд").click();
    await page.getByTestId("assistant-message").waitFor();
    await button(page, "Остановить").click();
    await page.getByRole("heading", { name: "Раунд завершён", exact: true }).waitFor();
    assert.equal(await page.getByText("Насколько хотелось ответить резко?").count(), 0);
    const fixtureCalls = (await audit()).filter(({ model }) => model === "fixture-case");
    assert.deepEqual(fixtureCalls.map(({ action }) => action), ["test", "reply"]);
    assert.equal(JSON.parse(fixtureCalls[1].messages[1].content).scenario.context, customContext);
    await button(page, "Новый раунд").click();
    await page.getByTestId("start-screen").waitFor();
  });
});

test("review API accepts a firm request and an exact quote for a personal attack in the same scenario", async () => {
  const connection = { provider: "openrouter", apiKey: fixtureKey, model: "fixture-tone" };
  const firm = await postLLM("analysis", connection, [opening, { role: "user", content: firmReply }]);
  assert.equal(firm.ok, true, JSON.stringify(firm));
  assert.equal(firm.analysis.sharpQuote, null);
  const sharp = await postLLM("analysis", connection, [opening, { role: "user", content: sharpReply }]);
  assert.equal(sharp.ok, true, JSON.stringify(sharp));
  assert.equal(sharp.analysis.sharpQuote, "Сколько можно тупить?");
  assert.ok(sharpReply.includes(sharp.analysis.sharpQuote));
});

test("LLM training keeps the draft after failure, retries review independently and never submits the impulse", async () => {
  await withPage({}, async (page) => {
    const posts = [];
    const urls = [];
    page.on("request", (request) => {
      urls.push(request.url());
      if (request.url().endsWith("/api/llm")) posts.push(request.postDataJSON());
    });
    await configureCustom(page, "fixture-retry");
    await page.getByText(/Описание случая и отправленные реплики получит/).waitFor();
    await button(page, "Начать раунд").click();
    await responseField(page).fill(privateDraft);
    await button(page, "Сохранить первый импульс").click();
    await responseField(page).fill(sharpReply);

    const rateLimit = page.waitForResponse((response) =>
      response.url().endsWith("/api/llm") &&
      response.request().postDataJSON().action === "reply");
    await button(page, "Отправить").click();
    const rejected = await (await rateLimit).json();
    assert.equal(rejected.ok, false);
    assert.match(rejected.error, /лимит|слишком много|ограничил частоту/i);
    assert.equal(await responseField(page).inputValue(), sharpReply);

    await button(page, "Отправить").click();
    await page.getByText(mockReply, { exact: true }).waitFor();
    const invalidAnalysis = page.waitForResponse((response) =>
      response.url().endsWith("/api/llm") &&
      response.request().postDataJSON().action === "analysis");
    await button(page, "Остановить").click();
    assert.match((await (await invalidAnalysis).json()).error, /цитата.*не совпала/i);
    await button(page, "Повторить разбор").waitFor();
    await page.getByText("Весь диалог", { exact: true }).click();
    const transcript = page.locator("details[open]");
    await transcript.getByText(sharpReply, { exact: true }).waitFor();
    await transcript.getByText(mockReply, { exact: true }).waitFor();
    await button(page, "Повторить разбор").click();
    await page.getByText("Сформулируйте действие и срок.", { exact: true }).waitFor();
    await page.getByText(privateDraft, { exact: true }).waitFor();

    assert.deepEqual(posts.map(({ action }) => action), ["test", "reply", "reply", "analysis", "analysis"]);
    assert.ok(!JSON.stringify(posts).includes(privateDraft));
    assert.ok(!JSON.stringify(await audit()).includes(privateDraft));
    assert.ok(!urls.some((url) => url.includes(fixtureKey)));
    const browserStorage = await page.evaluate(() =>
      JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie]));
    assert.ok(!browserStorage.includes(fixtureKey));
    await page.reload();
    await button(page, "Настройки").click();
    assert.equal(await page.getByLabel("API-ключ", { exact: true }).inputValue(), "");
  });
});

test("stopping while a provider reply is pending aborts that request and ignores its late result", async () => {
  await withPage({}, async (page) => {
    await configureCustom(page, "fixture-slow");
    await button(page, "Начать раунд").click();
    await responseField(page).fill(firmReply);
    const cancelled = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith("/api/llm") && request.postDataJSON().action === "reply",
    });
    await button(page, "Отправить").click();
    await eventually(async () => (await audit()).some(
      ({ model, action }) => model === "fixture-slow" && action === "reply",
    ), "The mocked provider did not receive the dialogue request");
    assert.ok(await button(page, "Отправить").isDisabled());
    await button(page, "Остановить").click();
    assert.match((await cancelled).failure().errorText, /abort/i);
    await page.getByTestId("review-screen").waitFor({ state: "visible" });
    await eventually(async () => (await audit()).some(
      ({ model, action }) => model === "fixture-slow" && action === "aborted",
    ), "Stopping the live round did not abort the upstream request");
    await delay(3600);
    assert.equal(await page.getByText("Поздняя реплика тестового собеседника.").count(), 0);
    assert.ok(await page.getByTestId("review-screen").isVisible());
  });
});
