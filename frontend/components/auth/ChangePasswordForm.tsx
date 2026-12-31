"use client";

import { useState } from "react";
import Link from "next/link";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import type { PublicUser } from "@/utils/types";
import { isStrongPassword, PasswordStrength } from "./PasswordStrength";

export default function ChangePasswordForm({ user }: { user: PublicUser }) {
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [channel, setChannel] = useState(user.email ? "email" : "sms");
  const [requestId, setRequestId] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inputClass = "min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-foreground";
  const canConfirm = /^[0-9]{6}$/.test(code) && isStrongPassword(password) && password === confirmation;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (requestId && !canConfirm)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/auth/password-change/${requestId ? "confirm" : "request"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestId ? { request_id: requestId, code, password, confirm_password: confirmation } : { channel }),
      });
      const data = await response.json();
      if (!response.ok) {
        const details = Object.values(data).flatMap((value) => Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : []).join(" ");
        throw new Error(details || (sw ? "Imeshindikana. Jaribu tena." : "Unable to complete the request."));
      }
      if (requestId) {
        setDone(true); setCode(""); setPassword(""); setConfirmation(""); setRequestId("");
      } else {
        if (typeof data.request_id !== "string") throw new Error(sw ? "Imeshindikana kuomba code." : "Unable to request a code.");
        setRequestId(data.request_id);
        setMessage(sw ? "Code imetumwa kwa mawasiliano ya akaunti yako. Inaisha baada ya dakika 10." : data.message);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to reach the server.");
    } finally { setBusy(false); }
  }

  return (
    <section className="mt-6 card-base p-5" style={{ maxWidth: 540 }}>
      <h3 className="text-lg font-semibold">{sw ? "Badili password" : "Change password"}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{sw ? `Unabadilisha password ya ${user.email}. Lazima uthibitishe email au namba iliyosajiliwa kwenye akaunti hii.` : `You are changing the password for ${user.email}. Verify the email or phone saved on this account first.`}</p>
      {done ? <div role="status" className="mt-4 space-y-3">
        <p>{sw ? "Password imebadilishwa. Sessions za zamani zimefungwa; ingia tena kwa password mpya." : "Password changed. Previous sessions have been signed out; sign in with your new password."}</p>
        <Link href="/auth?mode=login" className="btn-gold inline-flex min-h-11 items-center rounded-md px-4">{sw ? "Ingia tena" : "Sign in again"}</Link>
      </div> : <form onSubmit={submit} className="mt-4 grid gap-3">
        <label htmlFor="change-password-channel" className="text-sm">{sw ? "Thibitisha kwa" : "Verify using"}</label>
        <select id="change-password-channel" value={channel} disabled={busy || !!requestId} onChange={(event) => setChannel(event.target.value)} className={inputClass}>
          {user.phone_number && <option value="sms">SMS — {user.phone_number}</option>}
          {user.email && <option value="email">Email — {user.email}</option>}
        </select>
        {requestId && <>
          <label htmlFor="change-password-code" className="text-sm">{sw ? "Verification code (tarakimu 6)" : "Verification code (6 digits)"}</label>
          <input id="change-password-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} disabled={busy} className={inputClass} />
          <label htmlFor="change-password-new" className="text-sm">{sw ? "Password mpya" : "New password"}</label>
          <input id="change-password-new" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} className={inputClass} />
          <PasswordStrength password={password} language={language} />
          <label htmlFor="change-password-confirm" className="text-sm">{sw ? "Rudia password mpya" : "Confirm new password"}</label>
          <input id="change-password-confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy} className={inputClass} />
          {confirmation && password !== confirmation && <p className="text-xs text-destructive">{sw ? "Passwords hazifanani." : "Passwords do not match."}</p>}
        </>}
        {message && <p role="status" className="text-sm">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy || (!!requestId && !canConfirm)} className="btn-gold min-h-11 rounded-md px-4 disabled:opacity-50">{busy ? (sw ? "Subiri…" : "Please wait…") : requestId ? (sw ? "Thibitisha na badili password" : "Verify and change password") : (sw ? "Tuma verification code" : "Send verification code")}</button>
        {requestId && <button type="button" disabled={busy} className="min-h-11 text-sm underline" onClick={() => { setRequestId(""); setCode(""); setPassword(""); setConfirmation(""); setMessage(""); setError(""); }}>{sw ? "Badili njia / omba code nyingine (subiri sekunde 60)" : "Change method / request another code (wait 60 seconds)"}</button>}
      </form>}
    </section>
  );
}
