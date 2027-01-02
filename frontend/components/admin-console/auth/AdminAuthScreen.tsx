"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { isStrongPassword } from "@/components/auth/PasswordStrength";
import AdminAuthLayout from "./AdminAuthLayout";
import styles from "./AdminAuth.module.css";

type Mode = "login" | "verify" | "setup" | "recover";
type ChallengeFlow = "login" | "security-setup";

function readMessage(data: unknown, fallback: string) {
  if (data && typeof data === "object") {
    if ("detail" in data && typeof data.detail === "string") return data.detail;
    if ("message" in data && typeof data.message === "string") return data.message;
  }
  return fallback;
}

export default function AdminAuthScreen({ mode }: { mode: Mode }) {
  const router = useRouter();
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const flow: ChallengeFlow = mode === "setup" ? "security-setup" : "login";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [code, setCode] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [restartRequired, setRestartRequired] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [channel, setChannel] = useState<"email" | "sms">("email");
  const [identifier, setIdentifier] = useState("");
  const [recoveryRequestId, setRecoveryRequestId] = useState("");
  const [recoveryDone, setRecoveryDone] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    if (mode !== "verify" && mode !== "setup") return;
    const controller = new AbortController();
    fetch(`/api/admin-console/auth/challenge/${flow}/status`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(readMessage(data, sw ? "Ombi la uthibitisho limeisha." : "The verification request has expired."));
        setMaskedEmail(String(data.masked_email ?? ""));
        setResendAt(Date.now() + Number(data.resend_after ?? 0) * 1000);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : (sw ? "Imeshindwa kuangalia code." : "Could not check this verification request."));
          setRestartRequired(true);
        }
      });
    return () => controller.abort();
  }, [flow, mode, sw]);

  useEffect(() => {
    if (mode !== "verify" && mode !== "setup") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [mode]);

  async function submitLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin-console/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(readMessage(data, sw ? "Imeshindwa kuingia. Hakiki taarifa zako." : "Sign-in failed. Check your credentials and try again."));
      setPassword(""); setShowPassword(false);
      if (data.requires_security_setup === true) router.replace("/admin-console/security/setup");
      else if (data.requires_two_factor === true) router.replace("/admin-console/verify");
      else throw new Error(sw ? "Uthibitishaji haujakamilika." : "Administrator verification could not be completed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (sw ? "Huduma haipatikani kwa sasa." : "Sign-in is temporarily unavailable."));
    } finally { setBusy(false); }
  }

  async function submitChallenge(action: "verify" | "resend" | "cancel") {
    if (busy || (action === "verify" && !/^[0-9]{6}$/.test(code))) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const response = await fetch(`/api/admin-console/auth/challenge/${flow}/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "verify" ? { code } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.restart_required === true) setRestartRequired(true);
        if (response.status === 429) setResendAt(Date.now() + Number(response.headers.get("retry-after")) * 1000);
        throw new Error(readMessage(data, sw ? "Code si sahihi au muda wake umeisha." : "The code is invalid or expired."));
      }
      if (action === "cancel") { router.replace("/admin-console/login"); return; }
      if (action === "resend") {
        setCode(""); setResendAt(Date.now() + Number(data.resend_after ?? 60) * 1000);
        setStatus(sw ? "Code mpya imetumwa." : "A new code has been sent.");
        return;
      }
      if (flow === "security-setup" && data.security_setup_complete === true) {
        setStatus(sw ? "2FA imewashwa. Ingia tena ili kufungua Admin Console." : "Two-step verification is enabled. Sign in again to open the Admin Console.");
        setRestartRequired(true); setCode("");
        return;
      }
      if (flow === "login" && data.authenticated === true) {
        router.replace("/admin-console");
        router.refresh();
        return;
      }
      throw new Error(sw ? "Uthibitishaji haujakamilika." : "Administrator verification could not be completed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (sw ? "Imeshindwa kuwasiliana na seva." : "Unable to reach the server."));
    } finally { setBusy(false); }
  }

  async function requestRecovery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const response = await fetch("/api/admin-console/auth/recovery/request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, identifier: identifier.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(readMessage(data, sw ? "Ombi halijatumwa." : "Unable to submit the recovery request."));
      setRecoveryRequestId(String(data.request_id ?? ""));
      setStatus(sw ? "Ikiwa taarifa zinaendana na akaunti hai, code itatumwa. Code huisha baada ya dakika 10." : "If the details match an active account, a code will be sent. It expires in 10 minutes.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (sw ? "Huduma haipatikani kwa sasa." : "Recovery is temporarily unavailable."));
    } finally { setBusy(false); }
  }

  async function confirmRecovery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (newPassword !== confirmPassword) { setError(sw ? "Nenosiri hazifanani." : "Passwords do not match."); return; }
    if (!isStrongPassword(newPassword)) { setError(sw ? "Nenosiri halijatimiza masharti ya usalama." : "Choose a password that meets the security requirements."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/admin-console/auth/recovery/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: recoveryRequestId, code: recoveryCode, password: newPassword, confirm_password: confirmPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(readMessage(data, sw ? "Code si sahihi au muda wake umeisha." : "The code is invalid or expired."));
      setRecoveryDone(true); setStatus(sw ? "Nenosiri limebadilishwa. Sasa unaweza kuingia." : "Password updated. You can now sign in.");
      setRecoveryCode(""); setNewPassword(""); setConfirmPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : (sw ? "Imeshindwa kuweka upya nenosiri." : "Unable to reset the password."));
    } finally { setBusy(false); }
  }

  const copy = sw ? {
    loginEyebrow: "UFIKIAJI WA MSIMAMIZI", loginTitle: "Ingia kwenye Admin Console", loginDescription: "Tumia akaunti ya msimamizi iliyoidhinishwa. Uthibitishaji wa hatua mbili unahitajika.",
    email: "Barua pepe", password: "Nenosiri", show: "Onyesha nenosiri", hide: "Ficha nenosiri", signIn: "Ingia salama", signingIn: "Inathibitisha…", forgot: "Umesahau nenosiri?",
    verifyEyebrow: "UTHIBITISHAJI WA MSIMAMIZI", verifyTitle: "Thibitisha kuingia", verifyDescription: `Weka code ya tarakimu 6 iliyotumwa kwa ${maskedEmail || "barua pepe yako"}. Inaisha ndani ya dakika 10.`,
    setupEyebrow: "SANIDI USALAMA", setupTitle: "Thibitisha 2FA", setupDescription: `Kabla ya kufungua console, weka code ya tarakimu 6 iliyotumwa kwa ${maskedEmail || "barua pepe ya akaunti"}.`,
    code: "Code ya uthibitisho", verify: "Thibitisha na uendelee", verifying: "Inathibitisha…", resend: "Tuma code nyingine", cancel: "Rudi kwenye kuingia", recoverEyebrow: "UREJESHAJI WA AKAUNTI", recoverTitle: "Weka upya nenosiri", recoverDescription: "Tuma code kwenye mawasiliano yaliyosajiliwa ya akaunti yako.", channel: "Tuma kupitia", emailChannel: "Barua pepe", smsChannel: "SMS", identifier: "Barua pepe au namba ya simu", sendCode: "Tuma code", reset: "Thibitisha na badilisha nenosiri", newPassword: "Nenosiri jipya", confirmPassword: "Rudia nenosiri jipya", backLogin: "Rudi kwenye Admin Console", continue: "Endelea", accountRecovery: "Urejeshaji wa akaunti", retry: "Jaribu tena kuingia", codeHint: "Code hii itatumika mara moja tu.",
  } : {
    loginEyebrow: "ADMINISTRATOR ACCESS", loginTitle: "Sign in to Admin Console", loginDescription: "Use an authorized administrator account. Two-step verification is required.",
    email: "Email address", password: "Password", show: "Show password", hide: "Hide password", signIn: "Sign in securely", signingIn: "Checking credentials…", forgot: "Forgot password?",
    verifyEyebrow: "ADMINISTRATOR VERIFICATION", verifyTitle: "Verify your sign-in", verifyDescription: `Enter the 6-digit code sent to ${maskedEmail || "your registered email"}. It expires in 10 minutes.`,
    setupEyebrow: "SECURITY SETUP", setupTitle: "Verify two-step access", setupDescription: `Before you can open the console, enter the 6-digit code sent to ${maskedEmail || "the account email"}.`,
    code: "Verification code", verify: "Verify and continue", verifying: "Verifying…", resend: "Send another code", cancel: "Back to sign in", recoverEyebrow: "ACCOUNT RECOVERY", recoverTitle: "Reset your password", recoverDescription: "Send a code to a saved contact method on your account.", channel: "Send code by", emailChannel: "Email", smsChannel: "SMS", identifier: "Email address or phone number", sendCode: "Send recovery code", reset: "Verify and reset password", newPassword: "New password", confirmPassword: "Confirm new password", backLogin: "Back to Admin Console", continue: "Continue", accountRecovery: "Account recovery", retry: "Try sign in again", codeHint: "This code can only be used once.",
  };

  return <AdminAuthLayout>
    {mode === "login" && <>
      <p className={styles.formEyebrow}>{copy.loginEyebrow}</p>
      <h2 className={styles.formTitle}>{copy.loginTitle}</h2>
      <p className={styles.formDescription}>{copy.loginDescription}</p>
      <form className={styles.form} onSubmit={submitLogin}>
        <div className={styles.field}><label className={styles.label} htmlFor="admin-email">{copy.email}</label><input id="admin-email" className={styles.input} type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></div>
        <div className={styles.field}><label className={styles.label} htmlFor="admin-password">{copy.password}</label><div className={styles.passwordWrap}><input id="admin-password" className={styles.input} type={showPassword ? "text" : "password"} autoComplete="current-password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className={styles.eyeButton} aria-label={showPassword ? copy.hide : copy.show} aria-controls="admin-password" onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button></div></div>
        <Link className={styles.textLink} href="/admin-console/recover">{copy.forgot}</Link>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <button className={styles.primaryButton} type="submit" disabled={busy}>{busy && <ApexLoader variant="inline" size={19} />}{busy ? copy.signingIn : copy.signIn}</button>
      </form>
    </>}

    {(mode === "verify" || mode === "setup") && <>
      <p className={styles.formEyebrow}>{mode === "setup" ? copy.setupEyebrow : copy.verifyEyebrow}</p>
      <h2 className={styles.formTitle}>{mode === "setup" ? copy.setupTitle : copy.verifyTitle}</h2>
      <p className={styles.formDescription}>{mode === "setup" ? copy.setupDescription : copy.verifyDescription}</p>
      {status && <p className={styles.status} role="status">{status}</p>}
      {!restartRequired && <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void submitChallenge("verify"); }}>
        <div className={styles.field}><label className={styles.label} htmlFor="admin-otp">{copy.code}</label><input id="admin-otp" className={styles.otpInput} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} /><p className={styles.otpHint}>{copy.codeHint}</p></div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <button className={styles.primaryButton} type="submit" disabled={busy || !/^[0-9]{6}$/.test(code)}>{busy && <ApexLoader variant="inline" size={19} />}{busy ? copy.verifying : copy.verify}</button>
        <div className={styles.formActions}><button className={styles.secondaryButton} type="button" disabled={busy || resendSeconds > 0} onClick={() => { void submitChallenge("resend"); }}>{copy.resend}{resendSeconds > 0 ? ` (${resendSeconds}s)` : ""}</button><button className={styles.secondaryButton} type="button" disabled={busy} onClick={() => { void submitChallenge("cancel"); }}>{copy.cancel}</button></div>
      </form>}
      {restartRequired && <div className={styles.formActions}><Link className={styles.primaryButton} href="/admin-console/login">{status ? copy.retry : copy.continue}</Link></div>}
      {error && restartRequired && <p className={styles.error} role="alert">{error}</p>}
    </>}

    {mode === "recover" && <>
      <p className={styles.formEyebrow}>{copy.recoverEyebrow}</p>
      <h2 className={styles.formTitle}>{recoveryDone ? (sw ? "Urejeshaji umekamilika" : "Recovery complete") : copy.recoverTitle}</h2>
      <p className={styles.formDescription}>{recoveryDone ? status : copy.recoverDescription}</p>
      {!recoveryDone && !recoveryRequestId && <form className={styles.form} onSubmit={requestRecovery}>
        <div className={styles.field}><label className={styles.label} htmlFor="recovery-channel">{copy.channel}</label><select id="recovery-channel" className={styles.select} value={channel} onChange={(event) => setChannel(event.target.value as "email" | "sms")}><option value="email">{copy.emailChannel}</option><option value="sms">{copy.smsChannel}</option></select></div>
        <div className={styles.field}><label className={styles.label} htmlFor="recovery-identifier">{copy.identifier}</label><input id="recovery-identifier" className={styles.input} type={channel === "email" ? "email" : "tel"} autoComplete={channel === "email" ? "email" : "tel"} required maxLength={254} value={identifier} onChange={(event) => setIdentifier(event.target.value)} /></div>
        {status && <p className={styles.status} role="status">{status}</p>}{error && <p className={styles.error} role="alert">{error}</p>}
        <button className={styles.primaryButton} type="submit" disabled={busy}>{busy && <ApexLoader variant="inline" size={19} />}{busy ? copy.signingIn : copy.sendCode}</button>
      </form>}
      {!recoveryDone && recoveryRequestId && <form className={styles.form} onSubmit={confirmRecovery}>
        <p className={styles.status} role="status">{status}</p>
        <div className={styles.field}><label className={styles.label} htmlFor="recovery-code">{copy.code}</label><input id="recovery-code" className={styles.otpInput} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value.replace(/[^0-9]/g, ""))} /></div>
        <div className={styles.field}><label className={styles.label} htmlFor="new-password">{copy.newPassword}</label><div className={styles.passwordWrap}><input id="new-password" className={styles.input} type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><button type="button" className={styles.eyeButton} aria-label={showPassword ? copy.hide : copy.show} aria-controls="new-password" onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button></div></div>
        <div className={styles.field}><label className={styles.label} htmlFor="confirm-password">{copy.confirmPassword}</label><div className={styles.passwordWrap}><input id="confirm-password" className={styles.input} type={showConfirm ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /><button type="button" className={styles.eyeButton} aria-label={showConfirm ? copy.hide : copy.show} aria-controls="confirm-password" onClick={() => setShowConfirm((value) => !value)}>{showConfirm ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button></div></div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <button className={styles.primaryButton} type="submit" disabled={busy || !/^[0-9]{6}$/.test(recoveryCode)}>{busy && <ApexLoader variant="inline" size={19} />}{busy ? copy.verifying : copy.reset}</button>
      </form>}
      <div className={styles.formActions}><Link className={styles.secondaryButton} href="/admin-console/login">{copy.backLogin}</Link></div>
    </>}
  </AdminAuthLayout>;
}
