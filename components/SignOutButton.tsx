"use client";

import { useState } from "react";
import {
  clearClientCachesAfterSignOut,
  postSignOut,
  signOutRedirectUrl,
} from "@/lib/sign-out-client";

export default function SignOutButton() {
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      disabled={busy}
      className="text-action text-sm"
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void (async () => {
          const outcome = await postSignOut();
          if (outcome.status === "failed") {
            setBusy(false);
            return;
          }
          await clearClientCachesAfterSignOut().catch(() => undefined);
          window.location.assign(
            signOutRedirectUrl(outcome.response, window.location.origin)
          );
        })();
      }}
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}