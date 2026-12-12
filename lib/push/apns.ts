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

export type ApnsDeliveryInput = {
  environment: ApnsHost;
  deviceToken: string;
  jwt: string;
  bundleId: string;
  payload: object;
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

function deliverApnsHttp2(input: ApnsDeliveryInput): Promise<ApnsDeliveryResult> {
  const origin = apnsOrigin(input.environment);
  const path = `/3/device/${input.deviceToken}`;
  const body = JSON.stringify(input.payload);

  return new Promise((resolve, reject) => {
    const client = http2.connect(origin);
    client.on("error", (err) => {
      client.close();
      reject(err);
    });

    const req = client.request({
      ":method": "POST",
      ":path": path,
      authorization: `bearer ${input.jwt}`,
      "apns-topic": input.bundleId,
      "apns-push-type": "alert",
      "content-type": "application/json",
    });

    const chunks: Buffer[] = [];
    req.on("response", (headers) => {
      const status = Number(headers[":status"] ?? 0);
      req.on("data", (chunk) => {
        chunks.push(chunk as Buffer);
      });
      req.on("end", () => {
        client.close();
        resolve({
          status,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("error", (err) => {
      client.close();
      reject(err);
    });
    req.end(body);
  });
}

export function apnsReasonIndicatesBadToken(status: number, body: string): boolean {
  if (status === 410) return true;
  try {
    const parsed = JSON.parse(body) as { reason?: string };
    return parsed.reason === "BadDeviceToken";
  } catch {
    return false;
  }
}