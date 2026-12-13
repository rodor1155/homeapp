import "server-only";

import { createHash } from "node:crypto";
import { DEFAULT_KID_LINK_TTL_DAYS } from "@/lib/kid-view";

export function hashKidToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function defaultKidLinkExpiresAt(
  from: Date = new Date(),
  ttlDays: number = DEFAULT_KID_LINK_TTL_DAYS
): string {
  const at = new Date(from.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  return at.toISOString();
}