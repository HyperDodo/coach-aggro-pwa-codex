import "server-only";

import { analysisPrompt, connectionPrompt, partnerPrompt } from "./server-prompts";

const presets = {
  openrouter: "https://openrouter.ai/api/v1",
  cheapai: "https://cheapai.io/v1",
  routerhub: "https://api.routerhub.ai/v1",
};

const maxMessageLength = 4000;
const providerTimeoutMs = 20_000;

type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

type ProviderMessage = ConversationMessage | { role: "system"; content: string };

type Scenario = {
  title: string;
  role: string;
  context: string;
  difficulty: "easy" | "medium" | "hard";
};

type Connection = {
  endpoint: string;
  apiKey: string;
  model: string;
};

type LlmRequest =
  | { action: "test"; connection: Connection }
  | {
      action: "reply" | "analysis";
      connection: Connection;
      scenario: Scenario;
      messages: ConversationMessage[];
    };

type Analysis = {
  whatWorked: string;
  sharpQuote: string | null;
  whyItMatters: string;
  alternativeReply: string;
  nextFocus: string;
};

export class LlmError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && value.trim().length > 0;
}

function normalizeBaseURL(value: string) {
  const source = value.trim();
  if (!/^https:\/\//i.test(source) || /[\s\\?#]/u.test(source)) return null;

  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const path = url.pathname.replace(/\/+$/, "");
    return url.origin + path;
  } catch {
    return null;
  }
}

function readConnection(value: unknown): Connection {
  if (!isRecord(value) || !isText(value.apiKey, 4096) || !isText(value.model, 300)) {
    throw new LlmError(400, "Введите API-ключ и ID модели в настройках подключения.");
  }

  const apiKey = value.apiKey.trim();
  if (!/^[\x21-\x7e]+$/.test(apiKey)) {
    throw new LlmError(400, "Проверьте API-ключ: в нём есть недопустимые символы.");
  }

  const { provider } = value;
  const model = value.model.trim();
  if (provider === "openrouter" || provider === "cheapai" || provider === "routerhub") {
    return { endpoint: `${presets[provider]}/chat/completions`, apiKey, model };
  }

  if (provider !== "custom" || !isText(value.baseURL, 2048)) {
    throw new LlmError(400, "Выберите провайдера и укажите Base URL для своего сервиса.");
  }

  const baseURL = normalizeBaseURL(value.baseURL);
  if (!baseURL) {
    throw new LlmError(400, "Укажите Base URL по HTTPS без логина, пароля и параметров.");
  }

  const extraURLs = (process.env.LLM_ALLOWED_BASE_URLS ?? "")
    .split(/[,\n]/u)
    .map(normalizeBaseURL);
  if (![...Object.values(presets), ...extraURLs].includes(baseURL)) {
    throw new LlmError(400, "Этот Base URL не разрешён на сервере приложения.");
  }

  return { endpoint: `${baseURL}/chat/completions`, apiKey, model };
}

function readScenario(value: unknown): Scenario {
  if (!isRecord(value)) {
    throw new LlmError(400, "Не найдены данные ситуации для диалога.");
  }

  const { title, role, context, difficulty } = value;
  if (
    !isText(title, 200) ||
    !isText(role, 200) ||
    !isText(context, 4000) ||
    (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard")
  ) {
    throw new LlmError(400, "Проверьте описание, роль и сложность ситуации.");
  }

  return { title, role, context, difficulty };
}

function readConversation(value: unknown, action: "reply" | "analysis"): ConversationMessage[] {
  if (!Array.isArray(value) || value.length > 7) {
    throw new LlmError(400, "Не удалось прочитать сообщения диалога.");
  }

  if (
    (action === "reply" && value.length > 0 && value.length % 2 !== 0) ||
    (action === "analysis" && value.length < 2)
  ) {
    throw new LlmError(400, "Для этого запроса нужен отправленный ответ.");
  }

  return value.map((message, index) => {
    const role = index % 2 === 0 ? "assistant" : "user";
    if (!isRecord(message) || message.role !== role || !isText(message.content, maxMessageLength)) {
      throw new LlmError(400, "Не удалось прочитать сообщения диалога.");
    }

    return { role, content: message.content };
  });
}

function readRequest(value: unknown): LlmRequest {
  if (!isRecord(value)) throw new LlmError(400, "Некорректный запрос.");

  const { action } = value;
  if (action !== "test" && action !== "reply" && action !== "analysis") {
    throw new LlmError(400, "Неизвестный тип запроса.");
  }

  const connection = readConnection(value.connection);
  if (action === "test") return { action, connection };

  return {
    action,
    connection,
    scenario: readScenario(value.scenario),
    messages: readConversation(value.messages, action),
  };
}

function providerError(status: number) {
  switch (status) {
    case 400:
    case 404:
    case 422:
      return new LlmError(422, "Провайдер отклонил запрос. Проверьте ID и доступность модели.");
    case 401:
    case 403:
      return new LlmError(401, "Провайдер не принял ключ. Проверьте ключ и его права доступа.");
    case 402:
      return new LlmError(402, "Провайдер требует оплату. Проверьте баланс аккаунта.");
    case 408:
    case 504:
      return new LlmError(504, "Провайдер не успел ответить. Попробуйте ещё раз.");
    case 429:
      return new LlmError(429, "Провайдер ограничил частоту запросов. Попробуйте чуть позже.");
    default:
      return new LlmError(502, "Провайдер сейчас не смог ответить. Попробуйте ещё раз.");
  }
}

function readCompletion(data: unknown) {
  const choice = isRecord(data) && Array.isArray(data.choices) ? data.choices[0] : null;
  const message = isRecord(choice) ? choice.message : null;
  if (!isRecord(message) || !isText(message.content, maxMessageLength)) {
    throw new LlmError(502, "Провайдер вернул ответ в неподдерживаемом формате.");
  }

  return message.content.trim();
}

async function complete(
  connection: Connection,
  messages: ProviderMessage[],
  requestSignal: AbortSignal,
) {
  const timeout = AbortSignal.timeout(providerTimeoutMs);
  const signal = AbortSignal.any([requestSignal, timeout]);

  try {
    const response = await fetch(connection.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: connection.model, messages }),
      cache: "no-store",
      redirect: "error",
      signal,
    });

    if (!response.ok) throw providerError(response.status);
    const data: unknown = await response.json();
    return readCompletion(data);
  } catch (error) {
    if (timeout.aborted) {
      throw new LlmError(504, "Провайдер не успел ответить. Попробуйте ещё раз.");
    }
    if (requestSignal.aborted) {
      throw new LlmError(499, "Запрос отменён.");
    }
    if (error instanceof LlmError) throw error;
    if (error instanceof SyntaxError) {
      throw new LlmError(502, "Провайдер вернул ответ в неподдерживаемом формате.");
    }

    throw new LlmError(502, "Не удалось связаться с провайдером. Проверьте подключение и повторите.");
  }
}

function readAnalysis(content: string, messages: ConversationMessage[]): Analysis {
  const invalidAnalysis = new LlmError(502, "Модель вернула неполный или некорректный разбор. Повторите запрос.");
  const fenced = /^\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i.exec(content);
  let value: unknown;

  try {
    value = JSON.parse(fenced?.[1] ?? content);
  } catch {
    throw invalidAnalysis;
  }

  if (!isRecord(value)) throw invalidAnalysis;

  const { whatWorked, sharpQuote, whyItMatters, alternativeReply, nextFocus } = value;
  if (
    !isText(whatWorked, 1000) ||
    !isText(whyItMatters, 1000) ||
    !isText(alternativeReply, 1000) ||
    !isText(nextFocus, 1000)
  ) {
    throw invalidAnalysis;
  }

  if (sharpQuote !== null) {
    if (!isText(sharpQuote, maxMessageLength)) throw invalidAnalysis;
    const isExactQuote = messages.some(
      (message) => message.role === "user" && message.content.includes(sharpQuote),
    );
    if (!isExactQuote) {
      throw new LlmError(502, "Цитата в разборе не совпала с отправленным ответом. Повторите запрос.");
    }
  }

  return {
    whatWorked: whatWorked.trim(),
    sharpQuote,
    whyItMatters: whyItMatters.trim(),
    alternativeReply: alternativeReply.trim(),
    nextFocus: nextFocus.trim(),
  };
}

export async function runLlmRequest(value: unknown, signal: AbortSignal) {
  const request = readRequest(value);
  if (request.action === "test") {
    await complete(
      request.connection,
      [
        { role: "system", content: connectionPrompt },
        { role: "user", content: "Ответь одним словом: ОК." },
      ],
      signal,
    );
    return {};
  }

  const { connection, scenario, messages } = request;
  if (request.action === "reply") {
    const reply = await complete(
      connection,
      [
        { role: "system", content: partnerPrompt },
        { role: "user", content: JSON.stringify({ scenario }) },
        ...messages,
      ],
      signal,
    );
    return { reply };
  }

  const raw = await complete(
    connection,
    [
      { role: "system", content: analysisPrompt },
      { role: "user", content: JSON.stringify({ scenario, messages }) },
    ],
    signal,
  );
  return { analysis: readAnalysis(raw, messages) };
}
