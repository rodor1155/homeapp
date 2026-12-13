"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  sendMagicLink,
  signInWithPassword,
  signUpWithPassword,
  type AuthState,
} from "@/app/actions/auth";
import { createClient } from "@/lib/supabase-client";
import { isCapacitorNative } from "@/lib/is-capacitor-native";
import {
  signInWithAppleNative,
  useHasNativeAppleSignIn,
} from "@/lib/native-apple-sign-in";
import { signInWithGoogleNative } from "@/lib/native-google-sign-in";
import { publicAppOrigin } from "@/lib/public-app-origin";
import PreAppShell from "@/components/PreAppShell";
import { Button, Field } from "@/components/ui";

export default function AuthPanel({
  mode,
  next = "/",
}: {
  mode: "sign-in" | "sign-up";
  /** Where to land once signed in. Already sanitised by the page. */
  next?: string;
}) {
  const isSignUp = mode === "sign-up";
  const passwordAction = isSignUp ? signUpWithPassword : signInWithPassword;
  const withNext = (path: string) =>
    next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;

  const [email, setEmail] = useState("");
  const [pwState, pwSubmit, pwPending] = useActionState<AuthState, FormData>(
    passwordAction,
    undefined
  );
  const [mlState, mlSubmit, mlPending] = useActionState<AuthState, FormData>(
    sendMagicLink,
    undefined
  );
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googlePending, setGooglePending] = useState(false);
  const showApple = useHasNativeAppleSignIn();
  const [appleError, setAppleError] = useState<string | null>(null);
  const [applePending, setApplePending] = useState(false);

  async function handleApple() {
    setAppleError(null);
    setGoogleError(null);
    setApplePending(true);
    const { error, cancelled } = await signInWithAppleNative();
    if (error || cancelled) {
      setAppleError(error);
      setApplePending(false);
      return;
    }
    // The session is in this WebView's cookies now; let the server route.
    window.location.assign(next);
  }

  async function handleGoogle() {
    setAppleError(null);
    setGoogleError(null);
    setGooglePending(true);

    if (isCapacitorNative()) {
      const { error } = await signInWithGoogleNative();
      if (error) {
        setGoogleError(error);
        setGooglePending(false);
      }
      return;
    }

    const supabase = createClient();
    const callback =
      next === "/"
        ? `${publicAppOrigin()}/auth/callback`
        : `${publicAppOrigin()}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callback },
    });
    if (error) {
      setGoogleError(error.message);
      setGooglePending(false);
    }
  }

  const notice =
    pwState?.error ??
    pwState?.success ??
    mlState?.error ??
    mlState?.success ??
    appleError ??
    googleError ??
    null;
  const isError = Boolean(
    pwState?.error || mlState?.error || appleError || googleError
  );

  return (
    <PreAppShell>
      <div className="sheet flex flex-col gap-5">
        <div>
          <h1 className="text-xl">
            {isSignUp ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {isSignUp
              ? "We’ll email you a confirmation link. After you confirm, sign in to set up your household."
              : "Sign in to pick up where you left off."}
          </p>
        </div>

        {showApple ? (
          <button
            type="button"
            onClick={handleApple}
            disabled={applePending || googlePending}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-black px-4 text-[17px] font-medium text-white disabled:opacity-60"
          >
            {/* U+F8FF is the Apple logo in iOS system fonts; this button only renders in the iPhone app. */}
            <span aria-hidden className="text-[19px] leading-none">
              {"\uF8FF"}
            </span>
            {applePending ? "Signing in…" : "Sign in with Apple"}
          </button>
        ) : null}

        <Button variant="quiet" type="button" onClick={handleGoogle} disabled={googlePending || applePending}>
          {googlePending ? "Taking you to Google…" : "Continue with Google"}
        </Button>

        <div className="flex items-center gap-3 text-xs text-ink-faint">
          <span className="h-px flex-1 bg-rule" />
          or use your email
          <span className="h-px flex-1 bg-rule" />
        </div>

        <form action={pwSubmit} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <Field label="Email">
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="field-input"
              placeholder="you@example.com"
            />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              required
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={isSignUp ? 8 : undefined}
              className="field-input"
              placeholder={isSignUp ? "At least 8 characters" : "Your password"}
            />
          </Field>
          <Button type="submit" disabled={pwPending} className="mt-1">
            {pwPending
              ? "One moment…"
              : isSignUp
                ? "Create account"
                : "Sign in"}
          </Button>
        </form>

        <form action={mlSubmit} className="flex flex-col">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <button
            type="submit"
            disabled={mlPending || email.length === 0}
            className="text-action self-start text-sm disabled:opacity-40"
          >
            {mlPending ? "Sending a link…" : "Email me a sign-in link instead"}
          </button>
        </form>

        {notice ? (
          <p
            className={`text-sm ${isError ? "mark-fault" : "mark-filed"}`}
          >
            {notice}
          </p>
        ) : null}
      </div>

      <p className="text-center text-sm text-ink-soft">
        {isSignUp ? (
          <>
            Already have an account?{" "}
            <Link className="text-action" href={withNext("/sign-in")}>
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link className="text-action" href={withNext("/sign-up")}>
              Create an account
            </Link>
          </>
        )}
      </p>

      <p className="text-center text-xs text-ink-faint">
        <Link href="/privacy" className="text-action text-xs">
          Privacy policy
        </Link>
        <span className="mx-2">·</span>
        <Link href="/terms" className="text-action text-xs">
          Terms
        </Link>
        <span className="mx-2">·</span>
        <Link href="/account-deletion" className="text-action text-xs">
          Delete your account
        </Link>
      </p>
    </PreAppShell>
  );
}
