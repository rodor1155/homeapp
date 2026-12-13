import { registerPushDevice, unregisterPushDevice } from "@/lib/push/register";
import { takeToken } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase-server";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4_096;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MESSAGE = "Too many push registration requests — try again later.";

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

type Body = {
  token?: unknown;
  environment?: unknown;
  appVersion?: unknown;
  app_version?: unknown;
};

function readEnvironment(value: unknown): "sandbox" | "production" | null {
  if (value === "sandbox" || value === "production") return value;
  return null;
}

function rateLimitUser(userId: string): Response | null {
  if (
    !takeToken(`push-register:user:${userId}`, {
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW_MS,
    })
  ) {
    return fail(429, RATE_LIMIT_MESSAGE);
  }
  return null;
}

export async function POST(request: Request) {
  let body: Body;
  try {
    const text = await request.text();
    if (text.length === 0 || text.length > MAX_BODY_BYTES) {
      return fail(400, "Invalid body.");
    }
    body = JSON.parse(text) as Body;
  } catch {
    return fail(400, "Invalid body.");
  }

  const token = typeof body.token === "string" ? body.token : "";
  const environment = readEnvironment(body.environment);
  if (!environment) {
    return fail(400, "Send environment sandbox or production.");
  }
  const appVersion =
    (typeof body.appVersion === "string" ? body.appVersion : null) ??
    (typeof body.app_version === "string" ? body.app_version : null);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "You are not signed in.");

  const limited = rateLimitUser(user.id);
  if (limited) return limited;

  const result = await registerPushDevice(supabase, user.id, {
    token,
    environment,
    appVersion,
  });
  if (!result.ok) return fail(result.status, result.error);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.has("token")) {
    return fail(400, "Send token in the request body, not the URL.");
  }

  let token = "";
  try {
    const text = await request.text();
    if (text.length === 0 || text.length > MAX_BODY_BYTES) {
      return fail(400, "Invalid body.");
    }
    const body = JSON.parse(text) as Body;
    if (typeof body.token === "string") token = body.token;
  } catch {
    return fail(400, "Invalid body.");
  }

  if (!token) return fail(400, "Send token.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "You are not signed in.");

  const limited = rateLimitUser(user.id);
  if (limited) return limited;

  const result = await unregisterPushDevice(supabase, user.id, token);
  if (!result.ok) return fail(result.status, result.error);
  return Response.json({ ok: true });
}