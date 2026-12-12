import "server-only";

function truthyEnv(name: string): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  return raw === "1" || raw === "true";
}

/** Off unless PUSH_ENABLED is 1/true. */
export function isPushEnabled(): boolean {
  return truthyEnv("PUSH_ENABLED");
}

export type ApnsCredentials = {
  keyId: string;
  teamId: string;
  privateKey: string;
  bundleId: string;
};

function readPrivateKey(): string | null {
  const raw = process.env.APNS_PRIVATE_KEY?.trim();
  if (!raw) return null;
  return raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
}

export function readApnsCredentials(): ApnsCredentials | null {
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  const privateKey = readPrivateKey();
  const bundleId = process.env.APNS_BUNDLE_ID?.trim();
  if (!keyId || !teamId || !privateKey || !bundleId) return null;
  return { keyId, teamId, privateKey, bundleId };
}