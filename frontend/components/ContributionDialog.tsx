"use client";

import { useEffect, useRef, useState } from "react";
import type { Guest } from "@/lib/data";
import styles from "./ContributionDialog.module.css";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  guests: Guest[];
  onSave: (form: {
    guest_id: string;
    amount: number;
    contribution_type: string;
    card_type: string;
    notes: string;
  }) => void;
}

export default function ContributionDialog({
  open,
  onOpenChange,
  guests,
  onSave,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({
    guest_id: "",
    amount: "",
    contribution_type: "Cash",
    card_type: "Single",
    notes: "",
  });

  useEffect(() => {
    if (open) {
      queueMicrotask(() => {
        setForm({
          guest_id: guests[0]?.id || "",
          amount: "",
          contribution_type: "Cash",
          card_type: "Single",
          notes: "",
        });
      });
    }
  }, [open, guests]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousBodyOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };

    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div className={styles.overlay}>
      <div
        className={styles.backdrop}
        aria-hidden="true"
        onClick={() => onOpenChange(false)}
      />
      <div
        ref={dialogRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contribution-dialog-title"
        tabIndex={-1}
      >
        <div className={styles.header}>
          <h2 id="contribution-dialog-title">
            Record contribution
          </h2>
        </div>
        <form
          id="contrib-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSave({ ...form, amount: Number(form.amount) || 0 });
          }}
          className={styles.form}
        >
          <div className={styles.field}>
            <label className={styles.label} htmlFor="contribution-guest">Guest</label>
            <select
              id="contribution-guest"
              className={styles.control}
              value={form.guest_id}
              onChange={(e) => setForm({ ...form, guest_id: e.target.value })}
            >
              {guests.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.fieldGrid}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="contribution-amount">Amount (TSh)</label>
              <input
                id="contribution-amount"
                type="number"
                required
                className={styles.control}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="contribution-method">Type</label>
              <select
                id="contribution-method"
                className={styles.control}
                value={form.contribution_type}
                onChange={(e) =>
                  setForm({ ...form, contribution_type: e.target.value })
                }
              >
                {["Cash", "Mobile Money", "Card", "Other"].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="contribution-card-type">
              Contribution card type
            </label>
            <select
              id="contribution-card-type"
              className={styles.control}
              value={form.card_type}
              onChange={(e) => setForm({ ...form, card_type: e.target.value })}
            >
              {["Single", "Double/Couple"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="contribution-notes">Notes</label>
            <input
              id="contribution-notes"
              className={styles.control}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </form>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="contrib-form"
            className={styles.saveButton}
          >
            Record
          </button>
        </div>
      </div>
    </div>
  );
}
