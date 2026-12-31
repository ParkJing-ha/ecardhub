"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export default function UsherInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [message, setMessage] = useState("Activating your usher check-in access…");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const activate = useCallback(async () => {
    setBusy(true);
    setMessage("Activating your usher check-in access…");
    try {
      const response = await fetch("/api/usher/invitations/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Invitation could not be activated.");
      router.replace("/dashboard?view=qr-verify");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invitation could not be activated.");
    } finally {
      setBusy(false);
    }
  }, [router, token]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void activate();
  }, [activate]);

  return <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-12">
    <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <p className="text-sm font-semibold text-primary">ApexKadi · Usher access</p>
      <h1 className="mt-3 font-heading text-2xl font-bold">Opening check-in</h1>
      <p className="mt-3 text-sm text-muted-foreground" role="status">{message}</p>
      {!busy && <button type="button" onClick={() => void activate()} className="mt-5 min-h-12 w-full rounded-xl bg-primary px-4 font-semibold text-primary-foreground">Retry activation</button>}
    </section>
  </main>;
}
