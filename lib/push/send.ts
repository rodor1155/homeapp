import "server-only";

import { createAdminClient } from "@/lib/supabase-admin";
import {
  apnsReasonIndicatesBadToken,
  apnsReasonIndicatesEnvironmentMismatch,
  deliverApns,
  getApnsJwt,
  type ApnsHost,
} from "@/lib/push/apns";
import { isPushEnabled, readApnsCredentials } from "@/lib/push/config";

export { isPushEnabled } from "@/lib/push/config";

export type PushPayload = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

export type SendPushOptions = {
  collapseId?: string;
  expirationEpochSeconds?: number;
  priority?: string;
};

export type SendPushResult =
  | { sent: number; skipped?: undefined }
  | { sent: number; skipped: string };

/** Lock-screen-safe copy for Ask Home — no child names, locations, or back-by times. */
export function buildAskHomePushPayload(
  kind: "new_request" | "decision"
): PushPayload {
  if (kind === "new_request") {
    return {
      title: "Hearth",
      body: "You have a new request to review.",
    };
  }
  return {
    title: "Hearth",
    body: "A request has been updated.",
  };
}

// TODO(ask-home): call sendPushToUser(buildAskHomePushPayload(...)) when a household Ask Home request is created or approved.

export async function sendPushToUser(
  userId: string,
  message: PushPayload,
  options?: SendPushOptions
): Promise<SendPushResult> {
  if (!isPushEnabled()) {
    return { sent: 0, skipped: "push_disabled" };
  }

  const creds = readApnsCredentials();
  if (!creds) {
    console.info("[push] skipped: missing APNS credentials");
    return { sent: 0, skipped: "missing_credentials" };
  }

  try {
    const admin = createAdminClient();
    const { data: devices, error } = await admin
      .from("push_devices")
      .select("id, token, environment")
      .eq("user_id", userId)
      .is("revoked_at", null);

    if (error) {
      console.error("[push] load devices failed", error.message);
      return { sent: 0, skipped: "load_failed" };
    }

    if (!devices?.length) {
      return { sent: 0, skipped: "no_devices" };
    }

    const jwt = getApnsJwt(creds);
    const apsPayload: Record<string, unknown> = {
      aps: {
        alert: { title: message.title, body: message.body },
        sound: "default",
      },
    };
    if (message.data) {
      for (const [key, value] of Object.entries(message.data)) {
        apsPayload[key] = value;
      }
    }

    let sent = 0;
    for (const device of devices) {
      const environment = device.environment as ApnsHost;
      if (environment !== "sandbox" && environment !== "production") continue;

      try {
        const result = await deliverApns({
          environment,
          deviceToken: device.token,
          jwt,
          bundleId: creds.bundleId,
          payload: apsPayload,
          collapseId: options?.collapseId,
          expirationEpochSeconds: options?.expirationEpochSeconds,
          priority: options?.priority,
        });

        if (result.status >= 200 && result.status < 300) {
          sent += 1;
          continue;
        }

        if (apnsReasonIndicatesEnvironmentMismatch(result.status, result.body)) {
          console.warn(
            "[push] APNs environment mismatch for device",
            device.id,
            device.environment
          );
        } else if (apnsReasonIndicatesBadToken(result.status, result.body)) {
          await admin
            .from("push_devices")
            .update({ revoked_at: new Date().toISOString() })
            .eq("id", device.id);
          console.info("[push] revoked bad token", device.id);
        } else {
          console.warn(
            "[push] APNs error",
            result.status,
            result.body.slice(0, 200)
          );
        }
      } catch (err) {
        console.error("[push] delivery failed", err);
      }
    }

    return { sent };
  } catch (err) {
    console.error("[push] unexpected failure", err);
    return { sent: 0, skipped: "error" };
  }
}