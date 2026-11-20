"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Guest } from "@/lib/data";
import { GUEST_CATEGORIES } from "@/lib/constants";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { translate } from "@/lib/i18n";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  guest: Guest | null;
  eventName?: string;
  onSave: (form: Partial<Guest>, options?: { keepOpen?: boolean }) => void | Promise<void>;
}

const emptyForm: Partial<Guest> = { full_name: "", phone: "", email: "", category: "Single", notes: "" };

export default function GuestDialog({ open, onOpenChange, guest, eventName, onSave }: Props) {
  const { language } = useAppPreferences();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Partial<Guest>>(emptyForm);
  const previousFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const add = !guest;
  const text = (key: string) => translate(language, "guestDialog", key);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    queueMicrotask(() => {
      setError("");
      setForm(guest ? { full_name: guest.full_name, phone: guest.phone, email: guest.email, category: guest.category, notes: guest.notes } : emptyForm);
    });
    requestAnimationFrame(() => nameRef.current?.focus());
    return () => previousFocus.current?.focus();
  }, [open, guest]);

  const close = useCallback(() => { if (!saving) onOpenChange(false); }, [onOpenChange, saving]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex='-1'])"));
      if (!controls.length) return;
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  if (!open) return null;

  const submit = async (event: React.FormEvent<HTMLFormElement>, keepOpen = false) => {
    event.preventDefault();
    if (saving) return;
    if (!(document.getElementById("guest-form") as HTMLFormElement | null)?.reportValidity()) return;
    setSaving(true); setError("");
    try {
      await onSave(form, { keepOpen });
      if (keepOpen) { setForm(emptyForm); requestAnimationFrame(() => nameRef.current?.focus()); }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : text("saveError"));
    } finally { setSaving(false); }
  };

  const inputClass = "h-11 w-full rounded-xl border border-neutral-300 bg-white px-3 text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-[#E8B930] focus-visible:ring-offset-2 dark:border-neutral-700 dark:bg-neutral-900";

  if (guest) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="absolute inset-0 bg-black/40" />
        <section ref={dialogRef} role="dialog" aria-modal="true" aria-busy={saving} aria-labelledby="guest-dialog-title" className="relative flex max-h-[calc(100dvh-24px)] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-card shadow-xl">
          <div className="border-b border-border px-4 py-3 sm:px-6"><h2 id="guest-dialog-title" className="font-heading text-lg font-semibold">{text("editTitle")}</h2></div>
          <form id="guest-form" onSubmit={(event) => void submit(event)} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="space-y-1.5"><label htmlFor="guest-full-name" className="text-sm font-medium">{text("fullName")} *</label><input ref={nameRef} id="guest-full-name" required className="min-h-11 w-full rounded-md border border-border bg-transparent px-3" value={form.full_name || ""} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><label htmlFor="guest-phone" className="text-sm font-medium">{text("phone")}</label><input id="guest-phone" className="min-h-11 w-full rounded-md border border-border bg-transparent px-3" value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="07xxxxxxxx" /></div>
              <div className="space-y-1.5"><label htmlFor="guest-email" className="text-sm font-medium">{text("email")} <span className="font-normal text-muted-foreground">({text("optional")})</span></label><input id="guest-email" type="email" className="min-h-11 w-full rounded-md border border-border bg-transparent px-3" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            </div>
            <div className="space-y-1.5"><label htmlFor="guest-category" className="text-sm font-medium">{text("category")}</label><select id="guest-category" className="min-h-11 w-full rounded-md border border-border bg-transparent px-2" value={form.category || "Single"} onChange={(e) => setForm({ ...form, category: e.target.value })}>{GUEST_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select></div>
            <div className="space-y-1.5"><label htmlFor="guest-notes" className="text-sm font-medium">{text("notes")} <span className="font-normal text-muted-foreground">({text("optional")})</span></label><textarea id="guest-notes" rows={2} className="w-full rounded-md border border-border bg-transparent p-2" value={form.notes || ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          </form>
          <footer className="grid shrink-0 grid-cols-2 gap-2 border-t border-border bg-card p-4 sm:flex sm:justify-end sm:px-6"><button type="button" disabled={saving} className="min-h-11 rounded-md border border-border px-4 disabled:opacity-60" onClick={close}>{text("cancel")}</button><button type="submit" disabled={saving} form="guest-form" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-primary-foreground disabled:opacity-60">{saving && <ApexLoader variant="inline" size={22} />}{saving ? text("saving") : text("saveChanges")}</button></footer>
        </section>
      </div>
    );
  }

  return (
    <div className="guest-dialog-overlay fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-busy={saving} aria-labelledby="guest-dialog-title" className="guest-dialog-card relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-2xl sm:rounded-2xl">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id="guest-dialog-title" className="font-heading text-xl font-semibold">{add ? text("title") : text("editTitle")}</h2>
            {add && eventName && <p className="mt-1 truncate text-sm text-muted-foreground">{eventName}</p>}
          </div>
          <button type="button" aria-label={text("close")} disabled={saving} onClick={close} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-50">×</button>
        </header>
        <form id="guest-form" onSubmit={(event) => void submit(event)} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
          <div className="space-y-1.5">
            <label htmlFor="guest-full-name" className="text-sm font-medium">{text("fullName")} <span aria-hidden="true" className="text-red-600">*</span><span className="sr-only"> {text("required")}</span></label>
            <input ref={nameRef} id="guest-full-name" required autoComplete="name" className={inputClass} value={form.full_name || ""} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><label htmlFor="guest-phone" className="text-sm font-medium">{text("phone")}</label><input id="guest-phone" className={inputClass} value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="07xxxxxxxx" autoComplete="tel" /></div>
            <div className="space-y-1.5"><label htmlFor="guest-email" className="text-sm font-medium">{text("email")} <span className="font-normal text-muted-foreground">({text("optional")})</span></label><input id="guest-email" type="email" autoComplete="email" className={inputClass} value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          </div>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">{text("category")}</legend><div className="grid grid-cols-3 gap-2" role="group" aria-label={text("category")}>
            {GUEST_CATEGORIES.map((category) => <button key={category} type="button" aria-pressed={(form.category || "Single") === category} onClick={() => setForm({ ...form, category })} className={`min-h-11 rounded-xl border px-2 text-sm font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-[#E8B930] ${((form.category || "Single") === category) ? "border-[#9A5A00] bg-[#FFF5D6] text-[#633900] dark:border-[#E8B930] dark:bg-[#49380D] dark:text-[#FFF1BB]" : "border-neutral-300 bg-white text-foreground hover:bg-muted dark:border-neutral-700 dark:bg-neutral-900"}`}>{category === "Double/Couple" ? text("double") : category === "VIP" ? text("vip") : text("single")}</button>)}
          </div><p className="text-xs text-muted-foreground">{text("categoryHelp")}</p></fieldset>
          <div className="space-y-1.5"><label htmlFor="guest-notes" className="text-sm font-medium">{text("notes")} <span className="font-normal text-muted-foreground">({text("optional")})</span></label><textarea id="guest-notes" rows={3} className={`${inputClass} h-auto resize-none py-2`} value={form.notes || ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        </form>
        <footer className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          {add && <button type="button" disabled={saving} onClick={(event) => void submit(event as unknown as React.FormEvent<HTMLFormElement>, true)} className="min-h-11 rounded-xl border border-neutral-300 px-4 text-sm font-semibold text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60 dark:border-neutral-700">{text("saveAnother")}</button>}
          <button type="button" disabled={saving} onClick={close} className="min-h-11 rounded-xl border border-neutral-300 px-5 text-sm font-semibold text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60 dark:border-neutral-700">{text("cancel")}</button>
          <button type="submit" disabled={saving} form="guest-form" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#E8B930] px-5 text-sm font-bold text-[#0F1F55] outline-none hover:bg-[#d9aa19] focus-visible:ring-2 focus-visible:ring-[#0F1F55] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70">{saving && <ApexLoader variant="inline" size={22} />}{saving ? text("saving") : add ? text("add") : text("saveChanges")}</button>
        </footer>
      </section>
    </div>
  );
}
