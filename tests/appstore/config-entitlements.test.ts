import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appStoreCountsSandboxEntitlements,
  isAppStoreConfigured,
} from "@/lib/appstore/config";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("appStoreCountsSandboxEntitlements", () => {
  it("counts Sandbox before Production App Store billing is configured", () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "");
    expect(isAppStoreConfigured()).toBe(false);
    expect(appStoreCountsSandboxEntitlements()).toBe(true);
  });

  it("does not count Sandbox after go-live unless explicitly enabled", () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000001");
    expect(isAppStoreConfigured()).toBe(true);
    expect(appStoreCountsSandboxEntitlements()).toBe(false);
  });

  it("counts Sandbox on production when APPSTORE_COUNT_SANDBOX_ENTITLEMENTS is true", () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000001");
    vi.stubEnv("APPSTORE_COUNT_SANDBOX_ENTITLEMENTS", "true");
    expect(appStoreCountsSandboxEntitlements()).toBe(true);
  });
});