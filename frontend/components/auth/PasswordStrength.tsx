"use client";

import { Check, Circle } from "lucide-react";

export type PasswordRule = {
  id: string;
  label: string;
  met: boolean;
};

export function getPasswordRules(password: string): PasswordRule[] {
  return [
    {
      id: "length",
      label: "At least 12 characters long",
      met: password.length >= 12,
    },
    {
      id: "uppercase",
      label: "Contains at least one uppercase letter (A-Z)",
      met: /[A-Z]/.test(password),
    },
    {
      id: "lowercase",
      label: "Contains at least one lowercase letter (a-z)",
      met: /[a-z]/.test(password),
    },
    {
      id: "number",
      label: "Contains at least one number (0-9)",
      met: /\d/.test(password),
    },
    {
      id: "special",
      label: "Contains at least one special character (@, #, $, !, %, *, ?, &)",
      met: /[^\w\s]/.test(password),
    },
  ];
}

export function isStrongPassword(password: string) {
  return getPasswordRules(password).every((rule) => rule.met);
}

export function PasswordStrength({
  password,
  language = "en",
}: {
  password: string;
  language?: "en" | "sw";
}) {
  const rules = getPasswordRules(password);
  const metCount = rules.filter((rule) => rule.met).length;
  const englishStrength =
    metCount <= 2 ? "Weak" : metCount <= 4 ? "Medium" : "Strong";
  const strength = language === "sw"
    ? englishStrength === "Weak" ? "Dhaifu" : englishStrength === "Medium" ? "Wastani" : "Imara"
    : englishStrength;
  const fill = `${(metCount / rules.length) * 100}%`;
  const strengthColor =
    englishStrength === "Strong"
      ? "#22c55e"
      : englishStrength === "Medium"
        ? "var(--amber-text)"
        : "var(--destructive)";
  const swahiliLabels: Record<string, string> = {
    length: "Angalau herufi 12",
    uppercase: "Ina herufi kubwa moja au zaidi (A-Z)",
    lowercase: "Ina herufi ndogo moja au zaidi (a-z)",
    number: "Ina namba moja au zaidi (0-9)",
    special: "Ina alama maalum moja au zaidi (@, #, $, !, %, *, ?, &)",
  };

  return (
    <div
      style={{
        marginTop: 10,
        padding: 12,
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: "var(--secondary)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 8,
          fontSize: 12,
          color: "var(--muted-foreground)",
        }}
      >
        <span>{language === "sw" ? "Nguvu ya nenosiri" : "Password strength"}</span>
        <strong style={{ color: strengthColor }}>{strength}</strong>
      </div>
      <div
        aria-hidden="true"
        style={{
          height: 7,
          borderRadius: 999,
          background: "var(--muted)",
          overflow: "hidden",
          marginBottom: 10,
        }}
      >
        <div
          style={{
            width: fill,
            height: "100%",
            borderRadius: 999,
            background: strengthColor,
            transition: "width 160ms ease, background-color 160ms ease",
          }}
        />
      </div>
      <ul
        style={{
          listStyle: "none",
          padding: 0,
          margin: 0,
          display: "grid",
          gap: 7,
        }}
      >
        {rules.map((rule) => (
          <li
            key={rule.id}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              color: rule.met ? "var(--auth-success, #16a34a)" : "var(--muted-foreground)",
              fontSize: 11,
              lineHeight: 1.35,
            }}
          >
            {rule.met ? <Check size={15} aria-hidden="true" /> : <Circle size={13} aria-hidden="true" />}
            <span>{language === "sw" ? swahiliLabels[rule.id] : rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
