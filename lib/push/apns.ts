import "server-only";

import { createSign } from "node:crypto";
import * as http2 from "node:http2";
import type { ApnsCredentials } from "@/lib/push/config";

const JWT_TTL_MS = 50 * 60 * 1000;

let cachedJwt: { token: string; expiresAt: number } | null = null;

function base64UrlJson(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function signApnsJwt(creds: ApnsCredentials, nowMs = Date.now()): string {
  const header = { alg: "ES256" as const, kid: creds.keyId };
  const iat = Math.floor(nowMs / 1000);
  const payload = { iss: creds.teamId, iat };
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(payload)}`;
  const sign = createSign("SHA256");
  sign.update(signingInput);
  sign.end();
  const signature = sign.sign({ key: creds.privateKey, dsaEncoding: "ieee-p1363" });
  return `${signingInput}.${signature.toString("base64url")}`;
}

export function getApnsJwt(creds: ApnsCredentials, nowMs = Date.now()): string {
  if (cachedJwt && cachedJwt.expiresAt > nowMs) {
    return cachedJwt.token;
  }
  const token = signApnsJwt(creds, nowMs);
  cachedJwt = { token, expiresAt: nowMs + JWT_TTL_MS };
  return token;
}

/** Test hook: reset cached JWT between cases. */
export function resetApnsJwtCacheForTests(): void {
  cachedJwt = null;
}

export type ApnsHost = "sandbox" | "production";

export function apnsOrigin(environment: ApnsHost): string {
  return environment === "sandbox"
    ? "https://api.sandbox.push.apple.com"
    : "https://api.push.apple.com";
}

export const DEFAULT_APNS_REQUEST_TIMEOUT_MS = 8_000;

const DEFAULT_APNS_EXPIRATION_TTL_SEC = 24 * 60 * 60;

export type ApnsDeliveryInput = {
  environment: ApnsHost;
  deviceToken: string;
  jwt: string;
  bundleId: string;
  payload: object;
  /** APNs `apns-priority` header; default `10` (immediate). */
  priority?: string;
  /** APNs `apns-expiration` as Unix epoch seconds; default now + 24h. */
  expirationEpochSeconds?: number;
  /** APNs `apns-collapse-id` when coalescing related alerts. */
  collapseId?: string;
  /** HTTP/2 session/request timeout; default {@link DEFAULT_APNS_REQUEST_TIMEOUT_MS}. */
  requestTimeoutMs?: number;
};

export type ApnsDeliveryResult = {
  status: number;
  body: string;
};

export type ApnsDeliverFn = (input: ApnsDeliveryInput) => Promise<ApnsDeliveryResult>;

let deliverOverride: ApnsDeliverFn | null = null;

export function setApnsDeliverForTests(fn: ApnsDeliverFn | null): void {
  deliverOverride = fn;
}

export function deliverApns(input: ApnsDeliveryInput): Promise<ApnsDeliveryResult> {
  if (deliverOverride) return deliverOverride(input);
  return deliverApnsHttp2(input);
}

export function apnsExpirationEpochSeconds(
  input: Pick<ApnsDeliveryInput, "expirationEpochSeconds">,
  nowSec = Math.floor(Date.now() / 1000)
): number {
  return input.expirationEpochSeconds ?? nowSec + DEFAULT_APNS_EXPIRATION_TTL_SEC;
}

/** Builds standard APNs HTTP/2 request headers (testable without a live connection). */
export function buildApnsRequestHeaders(
  input: ApnsDeliveryInput,
  nowSec = Math.floor(Date.now() / 1000)
): http2.OutgoingHttpHeaders {
  const path = `/3/device/${input.deviceToken}`;
  const headers: http2.OutgoingHttpHeaders = {
    ":method": "POST",
    ":path": path,
    authorization: `bearer ${input.jwt}`,
    "apns-topic": input.bundleId,
    "apns-push-type": "alert",
    "apns-priority": input.priority ?? "10",
    "apns-expiration": String(apnsExpirationEpochSeconds(input, nowSec)),
    "content-type": "application/json",
  };
  if (input.collapseId) {
    headers["apns-collapse-id"] = input.collapseId;
  }
  return headers;
}

function deliverApnsHttp2(input: ApnsDeliveryInput): Promise<ApnsDeliveryResult> {
  const origin = apnsOrigin(input.environment);
  const body = JSON.stringify(input.payload);
  const timeoutMs = input.requestTimeoutMs ?? DEFAULT_APNS_REQUEST_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };

    const client = http2.connect(origin);
    const timer = setTimeout(() => {
      client.destroy();
      finish(() => {
        reject(new Error(`APNs request timed out after ${timeoutMs}ms`));
      });
    }, timeoutMs);

    client.on("error", (err) => {
      client.close();
      finish(() => reject(err));
    });

    const req = client.request(buildApnsRequestHeaders(input));

    const chunks: Buffer[] = [];
    req.on("response", (headers) => {
      const status = Number(headers[":status"] ?? 0);
      req.on("data", (chunk) => {
        chunks.push(chunk as Buffer);
      });
      req.on("end", () => {
        client.close();
        finish(() => {
          resolve({
            status,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      });
    });
    req.on("error", (err) => {
      client.close();
      finish(() => reject(err));
    });
    req.end(body);
  });
}

export function apnsReasonIndicatesEnvironmentMismatch(
  _status: number,
  body: string
): boolean {
  try {
    const parsed = JSON.parse(body) as { reason?: string };
    const reason = parsed.reason;
    return (
      reason === "DeviceTokenNotForTopic" ||
      reason === "BadEnvironmentKeyInToken"
    );
  } catch {
    return false;
  }
}

export function apnsReasonIndicatesBadToken(status: number, body: string): boolean {
  if (apnsReasonIndicatesEnvironmentMismatch(status, body)) return false;
  if (status === 410) return true;
  try {
    const parsed = JSON.parse(body) as { reason?: string };
    return parsed.reason === "BadDeviceToken";
  } catch {
    return false;
  }
}