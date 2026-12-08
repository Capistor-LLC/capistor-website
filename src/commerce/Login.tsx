import {useCopy} from "../i18n/locale";
import { useEffect, useState, FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase, hasSupabase, enabledSignInProviders } from "../lib/supabase";
import { useAuth } from "../lib/useAuth";
import { Notice } from "./Shell";
import { api } from "./api";
import { parseEmailLink } from "./emailLink";
export function safeNext(value: string | null) {
  if(value?.startsWith("/ar/"))value=value.slice(3);
  return value &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !/[\\\r\n]/.test(value)
    ? value
    : "/portal";
}
export default function Login() {
  const tr=useCopy();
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
  const [address, setAddress] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [retryIn, setRetryIn] = useState(0);
  const [resent, setResent] = useState(false);
  useEffect(() => {
    if (!retryIn) return;
    const timer = window.setTimeout(() => setRetryIn(n => Math.max(0, n - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retryIn]);
  const [mode, setMode] = useState<
    "signin" | "signup" | "reset" | "magic"
  >(!recovering && !emailLink && params.get("mode") === "signup" ? "signup" : "signin");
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
  function returnUrl() {
    return `${window.location.origin}/login?next=${encodeURIComponent(next)}${document.documentElement.lang==="ar"?"&lang=ar":""}`;
  }
  async function requestLink(email: string, kind: "signup" | "magic" | "reset") {
    const emailRedirectTo = returnUrl();
    if (kind === "signup")
      return supabase.auth.resend({ type:"signup", email, options:{emailRedirectTo} });
    if (kind === "reset")
      return supabase.auth.resetPasswordForEmail(email, {redirectTo: emailRedirectTo + "&recovery=1"});
    return supabase.auth.signInWithOtp({email, options:{emailRedirectTo}});
  }
  async function resend() {
    if (busy || retryIn || !address) return;
    setBusy(true); setError(""); setResent(false);
    try {
      const {error} = await requestLink(address, mode === "signin" ? "signup" : mode);
      if (error) {
        if (error.status === 429) setRetryIn(60);
        setError(error.message);
        return;
      }
      setUnconfirmed(false); setResent(true); setRetryIn(60);
    } catch {
      setError("Unable to request a link. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  function returnToForm(edit: boolean) {
    setError(""); setSent(false); setUnconfirmed(false); setResent(false);
    if (!edit) setMode("signin");
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    setAddress(email);
    const password = String(form.get("password") || "");
    try {
      const {error} = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : mode === "signup"
          ? await supabase.auth.signUp({ email, password, options: {emailRedirectTo: returnUrl()} })
          : await requestLink(email, mode);
      if (mode === "signin" && error?.code === "email_not_confirmed") {
        setUnconfirmed(true); setSent(true);
        if (email !== address) setRetryIn(0);
      } else if (error) setError(error.message);
      else if (mode !== "signin") {
        setRetryIn(60); setSent(true);
      }
    } catch {
      setError("Unable to connect. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  async function oauth(provider: "google" | "apple") {
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: returnUrl(),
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
        <title>{tr("Client sign-in — Capistor")}</title>
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      <div className="auth-layout">
      <div className="login-card">
        <h1>{loading || user || emailLink || recovering ? tr("Your Capistor account") : sent ? tr("Check your inbox") : mode === "signup" ? tr("Create your account") : mode === "reset" ? tr("Reset your password") : mode === "magic" ? tr("Sign in by email") : tr("Sign in to Capistor")}</h1>
        {!sent && <p className="auth-intro">{next.startsWith("/checkout/") ? tr("Sign in or create an account to continue to your selected service.") : next.startsWith("/portal/review/") ? tr("Sign in with the account you want to use for this order and its files.") : tr("Access your orders, project updates and files.")}</p>}
        {!hasSupabase ? (
          <Notice>
            {tr("Client sign-in is being prepared. Email")}{" "}
            <a href="mailto:inquiry@capistortechnologies.com">{tr("inquiry@capistortechnologies.com")}</a> {tr("to start a project.")}
          </Notice>
        ) : loading ? (
          <p>{tr("Checking your account…")}</p>
        ) : emailLink ? (
          <div className="stack-form">
            <h2>{recovering ? tr("Continue to set your password") : tr("Confirm your email link")}</h2>
            <p>{tr("Continue only if you requested this email from Capistor. This link can be used once.")}</p>
            <button className="button" disabled={busy} onClick={() => void confirmEmailLink()}>{busy ? tr("Verifying…") : tr("Continue securely")}</button>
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
            <h2>{tr("Set your new password")}</h2>
            <label>{tr("New password")}<input name="new_password" type="password" minLength={12} autoComplete="new-password" required /></label>
            <label>{tr("Confirm password")}<input name="confirm_password" type="password" minLength={12} autoComplete="new-password" required /></label>
            <button className="button" disabled={busy}>{tr("Save new password")}</button>
          </form>
        ) : user ? (
          <>
            <h2>
              {isStaff ? tr("Protect your admin account") : tr("You’re signed in")}
            </h2>
            {isStaff && !isAdmin ? (
              <>
                <p>
                  {tr("Administrator access requires an authenticator code. Your client account stays separate from administrative permissions.")}
                </p>
                {!factor ? (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={prepareMfa}
                  >
                    {tr("Set up or verify two-factor access")}
                  </button>
                ) : (
                  <form className="stack-form" onSubmit={verify}>
                    {factor.qr && (
                      <>
                        <p>{tr("Scan this QR code in your authenticator app.")}</p>
                        <img
                          src={factor.qr}
                          alt={tr("Authenticator enrollment QR code")}
                        />
                        <details>
                          <summary>{tr("Use a setup key instead")}</summary>
                          <code className="fingerprint">{factor.secret}</code>
                        </details>
                      </>
                    )}
                    <label>
                      {tr("Six-digit authenticator code")}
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
                      {tr("Verify & continue")}
                    </button>
                  </form>
                )}
              </>
            ) : user.email?.toLowerCase() === "krish.shoaib55@gmail.com" &&
              !isStaff ? (
              <>
                <p>
                  {tr("This is the designated owner account. Activate it once, then protect the workspace with an authenticator.")}
                </p>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void activateOwner()}
                >
                  {tr("Activate owner workspace")}
                </button>
              </>
            ) : (
              <p>
                {tr("This account does not have administrator access.")}{" "}
                <Link to="/portal">{tr("Open your client portal.")}</Link>
              </p>
            )}
            <button className="small-button" onClick={() => void signOut()}>
              {tr("Sign out")}
            </button>
          </>
        ) : sent ? (
          <div className="auth-inbox">
            <p role="status">
              {unconfirmed ? tr("Confirm your email before signing in. Look for the verification link at")
                : mode === "reset" ? tr("Look for the password reset link at")
                : mode === "magic" ? tr("Look for the sign-in link at")
                : tr("Look for the verification link at")}
              <strong dir="ltr">{address}</strong>
            </p>
            <p>{tr("Check spam or junk for a message from Shoaib Mustafa. Open the newest link in this browser.")}</p>
            {resent && <Notice>{tr("New link requested. Use the latest email.")}</Notice>}
            <div className="stack-form">
              <button className="button" disabled={busy || retryIn > 0} onClick={() => void resend()}>
                {tr("Resend email")}{retryIn > 0 && <bdi> ({retryIn})</bdi>}
              </button>
              {providers.google && mode !== "reset" && <>
                <button className="button secondary" disabled={busy} onClick={() => void oauth("google")}>{tr("Continue with Google")}</button>
                <small>{tr("Use the same Google account each time to find your orders.")}</small>
              </>}
            </div>
            <div className="login-options">
              <button disabled={busy} onClick={() => returnToForm(true)}>{tr("Change email address")}</button>
              {mode !== "signin" && <button disabled={busy} onClick={() => returnToForm(false)}>{tr("Back to sign in")}</button>}
            </div>
          </div>
        ) : (
          <>
            <form onSubmit={login} className="stack-form">
              <label>
                {tr("Email address")}
                <input type="email" name="email" required autoComplete="email" defaultValue={address} />
              </label>
              {(mode === "signin" || mode === "signup") && (
                <label>
                  {tr("Password")}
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
              {mode === "signin" && <button type="button" className="auth-reset" disabled={busy} onClick={() => { setError(""); setMode("reset"); }}>{tr("Forgot password?")}</button>}
              {mode === "signup" && <small>{tr("Use at least 12 characters.")}</small>}
              <button className="button" disabled={busy}>
                {busy
                  ? tr("Please wait…")
                  : mode === "signup"
                    ? tr("Create secure account")
                    : mode === "reset"
                      ? tr("Send password reset")
                      : mode === "magic"
                        ? tr("Email a one-time link")
                        : tr("Sign in")}
              </button>
            </form>
            {(mode === "signin" || mode === "signup") && (providers.google || providers.apple) && <>
            <div className="login-divider"><span>{tr("or")}</span></div>
            <div className="oauth-grid">
              {providers.google && <button
                className="button secondary"
                disabled={busy}
                onClick={() => void oauth("google")}
              >
                {tr("Continue with Google")}
              </button>}
              {providers.apple && <button
                className="button secondary"
                disabled={busy}
                onClick={() => void oauth("apple")}
              >
                {tr("Continue with Apple")}
              </button>}
            </div>
            </>}
            <div className="login-options">
              {mode === "signin" ? <>
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("signup"); }}>{tr("Create an account")}</button>
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("magic"); }}>{tr("Use a one-time email link")}</button>
              </> : (
                <button type="button" disabled={busy} onClick={() => { setError(""); setMode("signin"); }}>{tr("Back to sign in")}</button>
              )}
            </div>
          </>
        )}
        {error && <Notice error>{tr(error)}</Notice>}
      </div>
      <figure className="auth-art">
        <img src="/redesign/macro-render.webp" alt="" />
        <figcaption>{tr("Component placement and layout from a Capistor board design")}</figcaption>
      </figure>
      </div>
    </div>
  );
}
