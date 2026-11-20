"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { isStrongPassword, PasswordStrength } from "@/components/auth/PasswordStrength";

function errorText(data: Record<string, unknown>): string {
  return Object.values(data).flatMap((value) => Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : []).join(" ") || "Unable to complete your request.";
}

export default function ResetPasswordPage() {
  const [channel, setChannel] = useState("email");
  const [identifier, setIdentifier] = useState("");
  const [requestId, setRequestId] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inputClass = "min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-foreground";
  const canReset = /^[0-9]{6}$/.test(code) && isStrongPassword(password) && password === confirmPassword;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (requestId && !canReset)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/auth/password-recovery/${requestId ? "confirm" : "request"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestId
          ? { request_id: requestId, code, password, confirm_password: confirmPassword }
          : { channel, identifier: identifier.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(errorText(data));
      if (requestId) {
        setDone(true); setPassword(""); setConfirmPassword(""); setCode(""); setRequestId("");
        setMessage("Your password has been reset. Sign in with your new password.");
      } else {
        if (typeof data.request_id !== "string") throw new Error("Unable to start password recovery.");
        setRequestId(data.request_id);
        setMessage(data.message);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to reach password recovery. Please try again.");
    } finally { setBusy(false); }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="card-base w-full max-w-md p-5 sm:p-6">
        <Link href="/auth?mode=login" className="mb-6 inline-flex min-h-11 items-center text-sm font-semibold">Back to sign in</Link>
        <h1 className="font-display text-3xl">Reset Password</h1>
        {!done && <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {requestId ? "Enter the six-digit code and choose a new password. The code expires after 10 minutes." : "Verify the email address or phone number saved on your account to reset your password."}
        </p>}
        {message && <p role="status" className="mt-4 rounded-md bg-secondary px-3 py-2 text-sm">{message}</p>}
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
        {!done && <form className="mt-6 flex flex-col gap-4" onSubmit={submit}>
          {!requestId ? <>
            <label className="text-sm" htmlFor="recovery-channel">Verification method</label>
            <select id="recovery-channel" value={channel} disabled={busy} onChange={(event) => { setChannel(event.target.value); setIdentifier(""); }} className={inputClass}>
              <option value="email">Email</option><option value="sms">SMS</option>
            </select>
            <label className="text-sm" htmlFor="recovery-contact">{channel === "email" ? "Registered email address" : "Registered phone number"}</label>
            <input id="recovery-contact" type={channel === "email" ? "email" : "tel"} autoComplete={channel === "email" ? "email" : "tel"} required maxLength={254} value={identifier} onChange={(event) => setIdentifier(event.target.value)} disabled={busy} className={inputClass} placeholder={channel === "email" ? "you@example.com" : "0749 717 702"} />
            <p className="text-xs text-muted-foreground">{channel === "email" ? "Recovery email is sent by APEXKADI from parkjingha@gmail.com." : "Look for an SMS from APEXKADI. Never share your code."}</p>
          </> : <>
            <label className="text-sm" htmlFor="recovery-code">Verification code</label>
            <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} disabled={busy} className={inputClass} />
            <label className="text-sm" htmlFor="new-password">New password</label>
            <div className="relative">
              <input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} className={`${inputClass} pr-12`} />
              <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
            <PasswordStrength password={password} />
            <label className="text-sm" htmlFor="confirm-password">Confirm password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={busy} className={inputClass} />
            {confirmPassword && password !== confirmPassword && <p className="text-xs text-destructive">Passwords do not match.</p>}
          </>}
          <button type="submit" disabled={busy || (requestId ? !canReset : !identifier.trim())} className="min-h-11 rounded-md bg-accent px-4 font-semibold text-accent-foreground disabled:opacity-50">
            {busy ? "Please wait…" : requestId ? "Verify and reset password" : "Send verification code"}
          </button>
          {requestId && <button type="button" disabled={busy} className="min-h-11 text-sm underline" onClick={() => { setRequestId(""); setCode(""); setPassword(""); setConfirmPassword(""); setMessage(""); setError(""); }}>Request a new code or change method</button>}
        </form>}
        {done && <Link href="/auth?mode=login" className="mt-6 inline-flex min-h-11 items-center font-semibold">Sign in</Link>}
      </div>
    </main>
  );
}
