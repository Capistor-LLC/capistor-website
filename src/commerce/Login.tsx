import { useEffect, useState, FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase, hasSupabase, enabledSignInProviders } from "../lib/supabase";
import { useAuth } from "../lib/useAuth";
import { Notice } from "./Shell";
import { api } from "./api";
import { parseEmailLink } from "./emailLink";
export function safeNext(value: string | null) {
  return value &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !/[\\\r\n]/.test(value)
    ? value
    : "/portal";
}
export default function Login() {
  const { user, isStaff, isAdmin, loading, signOut } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get("next"));
  const [emailLink, setEmailLink] = useState(() => parseEmailLink(params));
  const recovering = params.get("recovery") === "1" || ["recovery","invite"].includes(params.get("type") || "");
  useEffect(() => {
    if (params.has("token_hash")) {
      const clean = new URL(window.location.href);
      clean.searchParams.delete("token_hash");
      window.history.replaceState(window.history.state, "", clean.pathname + clean.search);
    }
  }, [params]);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [mode, setMode] = useState<
    "signin" | "signup" | "reset" | "magic"
  >("signin");
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState({google:false, apple:false});
  useEffect(() => {
    let active = true;
    enabledSignInProviders().then((result) => {if (active) setProviders(result);}).catch(() => { /* Email sign-in remains available if discovery fails. */ });
    return () => {active = false;};
  }, []);
  const [factor, setFactor] = useState<{
    id: string;
    qr?: string;
    secret?: string;
  } | null>(null);
  useEffect(() => {
    if (!emailLink && !recovering && !loading && user && (!next.startsWith("/admin") || isAdmin))
      navigate(next, { replace: true });
  }, [loading, user, isAdmin, next, navigate, recovering, emailLink]);
  async function confirmEmailLink() {
    if (!emailLink) return;
    setBusy(true); setError("");
    try {
      const {error} = await supabase.auth.verifyOtp(emailLink);
      if (error) throw error;
      setEmailLink(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "This link could not be verified. Request a new email and try again.");
    } finally { setBusy(false); }
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password") || "");
    const redirectTo = `${window.location.origin}/login?next=${encodeURIComponent(next)}`;
    let result: { error: Error | null };
    if (mode === "signin")
      result = await supabase.auth.signInWithPassword({ email, password });
    else if (mode === "signup")
      result = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirectTo },
      });
    else if (mode === "reset")
      result = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${redirectTo}&recovery=1`,
      });
    else
      result = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo },
      });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else setSent(true);
  }
  async function oauth(provider: "google" | "apple") {
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/login?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      setError(error.message);
      setBusy(false);
    }
  }
  async function activateOwner() {
    setBusy(true);
    setError("");
    try {
      await api("bootstrap-owner", {});
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function prepareMfa() {
    setError("");
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const existing = data.totp.find((f) => f.status === "verified");
      if (existing) setFactor({ id: existing.id });
      else {
        for (const stale of data.all.filter(
          (f) => f.factor_type === "totp" && f.status === "unverified",
        ))
          await supabase.auth.mfa.unenroll({ factorId: stale.id });
        const { data: enrolled, error } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Capistor admin",
        });
        if (error) throw error;
        setFactor({
          id: enrolled.id,
          qr: enrolled.totp.qr_code,
          secret: enrolled.totp.secret,
        });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!factor) return;
    setBusy(true);
    setError("");
    const code = String(new FormData(e.currentTarget).get("code"));
    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code,
    });
    if (error) {
      setError(error.message);
      setBusy(false);
    } else setBusy(false);
  }
  return (
    <div className="auth-page">
      <Helmet>
        <title>Client sign-in — Capistor</title>
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      <div className="auth-layout">
      <div className="login-card">
        <h1>{loading || user || emailLink || recovering ? "Your Capistor account" : mode === "signup" ? "Create your account" : mode === "reset" ? "Reset your password" : mode === "magic" ? "Sign in by email" : "Sign in to Capistor"}</h1>
        <p className="auth-intro">{next.startsWith("/checkout/") ? "Sign in or create an account to continue to your selected service." : "Access your orders, project updates and files."}</p>
        {!hasSupabase ? (
          <Notice>
            Client sign-in is being prepared. Email{" "}
            <a href="mailto:inquiry@capistortechnologies.com">inquiry@capistortechnologies.com</a> to
            start a project.
          </Notice>
        ) : loading ? (
          <p>Checking your account…</p>
        ) : emailLink ? (
          <div className="stack-form">
            <h2>{recovering ? "Continue to set your password" : "Confirm your email link"}</h2>
            <p>Continue only if you requested this email from Capistor. This link can be used once.</p>
            <button className="button" disabled={busy} onClick={() => void confirmEmailLink()}>{busy ? "Verifying…" : "Continue securely"}</button>
          </div>
        ) : recovering && user ? (
          <form className="stack-form" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setError("");
            const fields = new FormData(e.currentTarget);
            const password = String(fields.get("new_password"));
            if (password !== fields.get("confirm_password")) { setError("Passwords do not match."); setBusy(false); return; }
            const result = await supabase.auth.updateUser({ password });
            setBusy(false);
            if (result.error) setError(result.error.message);
            else navigate(next, {replace:true});
          }}>
            <h2>Set your new password</h2>
            <label>New password<input name="new_password" type="password" minLength={12} autoComplete="new-password" required /></label>
            <label>Confirm password<input name="confirm_password" type="password" minLength={12} autoComplete="new-password" required /></label>
            <button className="button" disabled={busy}>Save new password</button>
          </form>
        ) : user ? (
          <>
            <h2>
              {isStaff ? "Protect your admin account" : "You’re signed in"}
            </h2>
            {isStaff && !isAdmin ? (
              <>
                <p>
                  Administrator access requires an authenticator code. Your
                  client account stays separate from administrative permissions.
                </p>
                {!factor ? (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={prepareMfa}
                  >
                    Set up or verify two-factor access
                  </button>
                ) : (
                  <form className="stack-form" onSubmit={verify}>
                    {factor.qr && (
                      <>
                        <p>Scan this QR code in your authenticator app.</p>
                        <img
                          src={factor.qr}
                          alt="Authenticator enrollment QR code"
                        />
                        <details>
                          <summary>Use a setup key instead</summary>
                          <code className="fingerprint">{factor.secret}</code>
                        </details>
                      </>
                    )}
                    <label>
                      Six-digit authenticator code
                      <input
                        name="code"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        autoComplete="one-time-code"
                      />
                    </label>
                    <button className="button" disabled={busy}>
                      Verify & continue
                    </button>
                  </form>
                )}
              </>
            ) : user.email?.toLowerCase() === "krish.shoaib55@gmail.com" &&
              !isStaff ? (
              <>
                <p>
                  This is the designated owner account. Activate it once, then
                  protect the workspace with an authenticator.
                </p>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void activateOwner()}
                >
                  Activate owner workspace
                </button>
              </>
            ) : (
              <p>
                This account does not have administrator access.{" "}
                <Link to="/portal">Open your client portal.</Link>
              </p>
            )}
            <button className="small-button" onClick={() => void signOut()}>
              Sign out
            </button>
          </>
        ) : sent ? (
          <Notice>
            {mode === "signin"
              ? "Signed in. Your workspace is opening."
              : mode === "signup"
                ? "Check your inbox to verify the new account, then return here to sign in."
                : mode === "reset"
                  ? "Check your inbox for the password reset link."
                  : "Check your inbox for a secure sign-in link and open it in this browser."}
            <button className="small-button" onClick={() => { setSent(false); setMode("signin"); }}>
              Back to sign in
            </button>
          </Notice>
        ) : (
          <>
            <form onSubmit={login} className="stack-form">
              <label>
                Email address
                <input type="email" name="email" required autoComplete="email" />
              </label>
              {(mode === "signin" || mode === "signup") && (
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={mode === "signup" ? 12 : undefined}
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                  />
                </label>
              )}
              {mode === "signin" && <button type="button" className="auth-reset" disabled={busy} onClick={() => { setError(""); setMode("reset"); }}>Forgot password?</button>}
              {mode === "signup" && <small>Use at least 12 characters.</small>}
              <button className="button" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : mode === "signup"
                    ? "Create secure account"
                    : mode === "reset"
                      ? "Send password reset"
                      : mode === "magic"
                        ? "Email a one-time link"
                        : "Sign in"}
              </button>
            </form>
            {(mode === "signin" || mode === "signup") && (providers.google || providers.apple) && <>
            <div className="login-divider"><span>or</span></div>
            <div className="oauth-grid">
              {providers.google && <button
                className="button secondary"
                disabled={busy}
                onClick={() => void oauth("google")}
              >
                Continue with Google
              </button>}
              {providers.apple && <button
                className="button secondary"
                disabled={busy}
                onClick={() => void oauth("apple")}
              >
                Continue with Apple
              </button>}
            </div>
            </>}
            <div className="login-options">
              {mode === "signin" ? <>
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("signup"); }}>Create an account</button>
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("magic"); }}>Use a one-time email link</button>
              </> : (
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("signin"); }}>Back to sign in</button>
              )}
            </div>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
      </div>
      <figure className="auth-art">
        <img src="/redesign/macro-render.webp" alt="" />
        <figcaption>Component placement and layout from a Capistor board design</figcaption>
      </figure>
      </div>
    </div>
  );
}
