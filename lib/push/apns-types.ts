export type ApnsHost = "sandbox" | "production";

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
  /** HTTP/2 session/request timeout; default 8s in deliver path. */
  requestTimeoutMs?: number;
};

export type ApnsDeliveryResult = {
  status: number;
  body: string;
};

export type ApnsDeliverFn = (input: ApnsDeliveryInput) => Promise<ApnsDeliveryResult>;