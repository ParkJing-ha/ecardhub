"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PublicUser } from "@/utils/types";
import { useAppPreferences } from "@/components/AppPreferencesProvider";

export default function TwoFactorSettings({ user }: { user: PublicUser }) {
  const { language } = useAppPreferences();
  const router = useRouter();
  const sw = language === "sw";
  const [requestId, setRequestId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const enabled = Boolean(user.two_factor_enabled);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || (requestId && !/^[0-9]{6}$/.test(code))) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/auth/two-factor/${requestId ? "confirm" : "request"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestId ? { request_id: requestId, code } : { action: enabled ? "disable" : "enable" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.error || "Unable to update two-step verification.");
      if (requestId) {
        setDone(true); setRequestId(""); setCode("");
        router.replace("/auth?mode=login");
        router.refresh();
      }
      else {
        if (typeof data.request_id !== "string") throw new Error("Unable to request a verification code.");
        setRequestId(data.request_id);
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to reach the server."); }
    finally { setBusy(false); }
  }
  return (
    <section className="card-base mt-6 p-5" style={{ maxWidth: 540 }}>
      <h3 className="text-lg font-semibold">{sw ? "Uthibitishaji wa hatua mbili (2FA)" : "Two-step verification (2FA)"}</h3>
      {done ? <p role="status" className="mt-4">{sw ? "Mipangilio ya 2FA imebadilishwa. Unaelekezwa kwenye kuingia tena…" : "Two-step verification updated. Redirecting to sign in…"}</p> : <>
        <p className="mt-2 text-sm font-medium">{enabled ? (sw ? "2FA imewashwa" : "2FA is on") : (sw ? "2FA haijawashwa" : "2FA is off")}</p>
        <p className="mt-2 text-sm text-muted-foreground">{sw ? `Ukikiwasha, kila unapoingia utaweka password na code ya email inayotumwa kwa ${user.email}.` : `When enabled, sign in with your password and an email code sent to ${user.email}.`}</p>
        <p className="mt-2 text-sm text-muted-foreground">{sw ? "Baada ya kuthibitisha mabadiliko haya, sessions zote zitafungwa na utaingia tena." : "Confirming this change signs out all sessions. You will need to sign in again."}</p>
        <form onSubmit={submit} className="mt-4 grid gap-3">
          {requestId && <>
            <p role="status" className="text-sm">{sw ? "Code imetumwa kwenye email yako. Inaisha baada ya dakika 10." : "A code has been sent to your email. It expires in 10 minutes."}</p>
            <label htmlFor="two-factor-settings-code" className="text-sm">Verification code</label>
            <input id="two-factor-settings-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} className="min-h-11 rounded-md border border-border bg-card px-3 tracking-widest" />
          </>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <button type="submit" disabled={busy || (!!requestId && !/^[0-9]{6}$/.test(code))} className="btn-gold min-h-11 rounded-md px-4 disabled:opacity-50">{busy ? (sw ? "Subiri…" : "Please wait…") : requestId ? (sw ? "Thibitisha mabadiliko" : "Confirm change") : enabled ? (sw ? "Zima 2FA kwa code ya email" : "Disable 2FA with an email code") : (sw ? "Washa 2FA kwa code ya email" : "Enable 2FA with an email code")}</button>
          {requestId && <button type="button" disabled={busy} onClick={() => { setRequestId(""); setCode(""); setError(""); }} className="min-h-11 text-sm underline">{sw ? "Ghairi / omba code nyingine (subiri sekunde 60)" : "Cancel / request another code (wait 60 seconds)"}</button>}
        </form>
      </>}
    </section>
  );
}
