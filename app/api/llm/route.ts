import { LlmError, runLlmRequest } from "../../../lib/server-llm";

export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Не удалось прочитать запрос." }, { status: 400, headers });
  }

  try {
    const result = await runLlmRequest(body, request.signal);
    return Response.json({ ok: true, ...result }, { headers });
  } catch (error) {
    const status = error instanceof LlmError ? error.status : 500;
    const message = error instanceof LlmError ? error.message : "Не удалось выполнить запрос. Попробуйте ещё раз.";
    return Response.json({ ok: false, error: message }, { status, headers });
  }
}
