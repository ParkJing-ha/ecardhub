"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHECKPOINTS } from "@/lib/constants";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import { translate } from "@/lib/i18n";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  eventName?: string;
  onSave: (form: {
    usher_name: string;
    usher_email: string;
    usher_phone: string;
    checkpoints: string[];
  }) => void | Promise<void>;
}

const emptyForm = {
  usher_name: "",
  usher_email: "",
  usher_phone: "",
  checkpoints: ["Entrance"],
};

export default function UsherDialog({ open, onOpenChange, eventName, onSave }: Props) {
  const { language } = useAppPreferences();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    ...emptyForm,
  });
  const previousFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const text = (key: string) => translate(language, "usherDialog", key);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    queueMicrotask(() => {
      setForm({ ...emptyForm });
      setError("");
    });
    requestAnimationFrame(() => nameRef.current?.focus());
    return () => previousFocus.current?.focus();
  }, [open]);

  const close = useCallback(() => {
    if (!saving) onOpenChange(false);
  }, [onOpenChange, saving]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const controls = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex='-1'])",
        ),
      );
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [close, open]);

  const toggleCp = (cp: string) =>
    setForm((f) => ({
      ...f,
      checkpoints: f.checkpoints.includes(cp)
        ? f.checkpoints.filter((x) => x !== cp)
        : [...f.checkpoints, cp],
    }));

  if (!open) return null;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!event.currentTarget.reportValidity()) return;
    setSaving(true);
    setError("");
    try {
      await onSave(form);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : text("saveError"));
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "h-11 w-full rounded-xl border border-neutral-300 bg-white px-3 text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-[#E8B930] focus-visible:ring-offset-2 dark:border-neutral-700 dark:bg-neutral-900";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-busy={saving}
        aria-labelledby="usher-dialog-title"
        aria-describedby="usher-dialog-description"
        className="guest-dialog-card relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-2xl sm:rounded-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id="usher-dialog-title" className="font-heading text-xl font-semibold">
              {text("title")}
            </h2>
            <p id="usher-dialog-description" className="mt-1 truncate text-sm text-muted-foreground">
              {eventName || text("subtitle")}
            </p>
          </div>
          <button
            type="button"
            aria-label={text("close")}
            disabled={saving}
            onClick={close}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-2xl leading-none text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-50"
          >
            ×
          </button>
        </header>
        <form
          id="usher-form"
          onSubmit={(event) => void submit(event)}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6"
        >
          {error && (
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="usher-full-name" className="text-sm font-medium">
              {text("fullName")} <span aria-hidden="true" className="text-red-600">*</span>
              <span className="sr-only"> {text("required")}</span>
            </label>
            <input
              ref={nameRef}
              id="usher-full-name"
              required
              disabled={saving}
              autoComplete="name"
              className={inputClass}
              value={form.usher_name}
              onChange={(e) => setForm({ ...form, usher_name: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="usher-phone" className="text-sm font-medium">{text("phone")}</label>
              <input
                id="usher-phone"
                type="tel"
                disabled={saving}
                autoComplete="tel"
                placeholder="07xxxxxxxx"
                className={inputClass}
                value={form.usher_phone}
                onChange={(e) =>
                  setForm({ ...form, usher_phone: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="usher-email" className="text-sm font-medium">
                {text("email")} <span className="font-normal text-muted-foreground">({text("optional")})</span>
              </label>
              <input
                id="usher-email"
                type="email"
                disabled={saving}
                autoComplete="email"
                className={inputClass}
                value={form.usher_email}
                onChange={(e) =>
                  setForm({ ...form, usher_email: e.target.value })
                }
              />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{text("checkpoints")}</legend>
            <div className="flex flex-wrap gap-2" role="group" aria-label={text("checkpoints")}>
              {CHECKPOINTS.map((cp) => (
                <button
                  type="button"
                  key={cp}
                  aria-pressed={form.checkpoints.includes(cp)}
                  disabled={saving}
                  onClick={() => toggleCp(cp)}
                  className={`min-h-11 rounded-xl border px-3 text-sm font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60 ${
                    form.checkpoints.includes(cp)
                      ? "border-[#9A5A00] bg-[#FFF5D6] text-[#633900] dark:border-[#E8B930] dark:bg-[#49380D] dark:text-[#FFF1BB]"
                      : "border-neutral-300 bg-white text-foreground hover:bg-muted dark:border-neutral-700 dark:bg-neutral-900"
                  }`}
                >
                  {cp}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{text("checkpointsHelp")}</p>
          </fieldset>
        </form>
        <footer className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            disabled={saving}
            className="min-h-11 rounded-xl border border-neutral-300 px-5 text-sm font-semibold text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-[#E8B930] disabled:opacity-60 dark:border-neutral-700"
            onClick={close}
          >
            {text("cancel")}
          </button>
          <button
            type="submit"
            form="usher-form"
            disabled={saving}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#E8B930] px-5 text-sm font-bold text-[#0F1F55] outline-none hover:bg-[#d9aa19] focus-visible:ring-2 focus-visible:ring-[#0F1F55] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {saving && <ApexLoader variant="inline" size={22} />}
            {saving ? text("saving") : text("assign")}
          </button>
        </footer>
      </section>
    </div>
  );
}
