"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { ApexLoader } from "@/components/ApexLoader";
import { useAppPreferences } from "../AppPreferencesProvider";
import { isStrongPassword, PasswordStrength } from "./PasswordStrength";
import LoginCodeForm from "./LoginCodeForm";
import RegistrationCodeForm from "./RegistrationCodeForm";
import AuthLayout from "./AuthLayout";
import styles from "./AuthLayout.module.css";
import type { RegistrationVerification } from "@/lib/registration-verification";

export default function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("mode") === "register" ? "register" : "login";
  const requestedPath = searchParams.get("next") || "/dashboard";
  const nextPath = requestedPath.startsWith("/") && !requestedPath.startsWith("//") && !requestedPath.includes("\\") ? requestedPath : "/dashboard";
  const authPath = (mode: "login" | "register") => {
    const params = new URLSearchParams({ mode });
    if (nextPath !== "/dashboard") params.set("next", nextPath);
    return `/auth?${params.toString()}`;
  };
  const returnToRequestedPage = () => window.location.assign(nextPath);
  const { language, t } = useAppPreferences();
  const [tab, setTab] = useState<"login" | "register">(initialMode);
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", confirm: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [pendingLogin, setPendingLogin] = useState<{ maskedEmail: string; cooldown: number } | null>(null);
  const [pendingRegistration, setPendingRegistration] = useState<RegistrationVerification | null>(null);
  const [registrationComplete, setRegistrationComplete] = useState(false);
  const loginVersion = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const version = loginVersion.current;
    fetch(initialMode === "register" ? "/api/auth/register/status" : "/api/auth/two-factor/login/status", { cache: "no-store", signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted && loginVersion.current === version && data.requires_two_factor === true) {
          setPendingLogin({ maskedEmail: String(data.masked_email), cooldown: Number(data.resend_after ?? 60) });
          setForm((current) => ({ ...current, password: "", confirm: "" }));
        }
        if (!controller.signal.aborted && loginVersion.current === version && data.requires_verification === true) {
          setPendingRegistration(data);
          setForm((current) => ({ ...current, password: "", confirm: "" }));
        }
      })
      .catch(() => { /* An unavailable status check does not prevent fresh sign-in. */ });
    return () => controller.abort();
  }, [initialMode]);

  const passwordReady = tab === "login" || isStrongPassword(form.password);
  const update = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const getErrorMessage = (data: unknown) => {
    if (!data || typeof data !== "object") return t(language, "errors", "authFailed");
    if ("error" in data && typeof data.error === "string") return data.error;
    if ("detail" in data && typeof data.detail === "string") return data.detail;
    const fieldMessages = Object.entries(data)
      .flatMap(([field, value]) => Array.isArray(value) ? value.map((message) => `${field}: ${String(message)}`) : typeof value === "string" ? [`${field}: ${value}`] : [])
      .join(" ");
    return fieldMessages || t(language, "errors", "authFailed");
  };

  const changeTab = (nextTab: "login" | "register") => {
    loginVersion.current += 1;
    setTab(nextTab);
    setError("");
    setRegistrationComplete(false);
    router.replace(authPath(nextTab), { scroll: false });
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    loginVersion.current += 1;
    setError("");
    if (tab === "register" && form.password !== form.confirm) {
      setError(t(language, "errors", "passwordsMismatch"));
      return;
    }
    if (tab === "register" && !isStrongPassword(form.password)) {
      setError(language === "sw" ? "Nenosiri halijatimiza masharti yote." : "Password must meet all requirements before registration.");
      return;
    }
    setLoading(true);
    const endpoint = tab === "register" ? "/api/auth/register" : "/api/auth/login";

    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(getErrorMessage(data));
        if (data.requires_two_factor === true) {
          setForm((current) => ({ ...current, password: "", confirm: "" }));
          setShowPassword(false);
          setPendingLogin({ maskedEmail: String(data.masked_email || "your registered email"), cooldown: Number(data.resend_after ?? 60) });
          return;
        }
        if (data.requires_verification === true) {
          setForm((current) => ({ ...current, password: "", confirm: "" }));
          setShowPassword(false);
          setShowConfirmPassword(false);
          setPendingRegistration(data);
          return;
        }
        if (tab === "register") throw new Error("Registration verification is required. Please try again.");
        returnToRequestedPage();
      })
      .catch((failure: Error) => setError(failure.message))
      .finally(() => setLoading(false));
  };

  const copy = language === "sw"
    ? {
      loginEyebrow: "Karibu tena",
      registerEyebrow: "Fungua akaunti yako",
      loginDescription: "Ingia ili kusimamia mialiko, wageni na matukio yako.",
      registerDescription: "Fungua akaunti ili uanze kutengeneza mialiko ya matukio.",
      showPassword: "Onyesha nenosiri",
      hidePassword: "Ficha nenosiri",
      forgotPassword: "Umesahau nenosiri?",
      noAccount: "Huna akaunti?",
      haveAccount: "Tayari una akaunti?",
    }
    : {
      loginEyebrow: "Welcome back",
      registerEyebrow: "Set up your account",
      loginDescription: "Sign in to manage your invitations, guests, and events.",
      registerDescription: "Create your account to start making invitations for your events.",
      showPassword: "Show password",
      hidePassword: "Hide password",
      forgotPassword: "Forgot password?",
      noAccount: "Don't have an account?",
      haveAccount: "Already have an account?",
    };

  return (
    <AuthLayout>
      <div className={styles.authContent}>
        {pendingRegistration ? (
          <RegistrationCodeForm
            initial={pendingRegistration}
            sw={language === "sw"}
            onVerified={() => {
              loginVersion.current += 1;
              setPendingRegistration(null);
              setRegistrationComplete(true);
              setTab("login");
              setError("");
              router.replace(authPath("login"), { scroll: false });
              router.refresh();
            }}
            onCancel={() => { loginVersion.current += 1; setPendingRegistration(null); setError(""); }}
          />
        ) : pendingLogin ? (
          <LoginCodeForm
            maskedEmail={pendingLogin.maskedEmail}
            initialCooldown={pendingLogin.cooldown}
            sw={language === "sw"}
            onVerified={returnToRequestedPage}
            onCancel={() => { setPendingLogin(null); setError(""); }}
          />
        ) : <>
          <header className={styles.formIntro}>
            <p className={styles.formEyebrow}>{tab === "login" ? copy.loginEyebrow : copy.registerEyebrow}</p>
            <h1 className={styles.formTitle}>{tab === "login" ? t(language, "auth", "login") : t(language, "auth", "register")}</h1>
            <p className={styles.formDescription}>{tab === "login" ? copy.loginDescription : copy.registerDescription}</p>
          </header>

          {registrationComplete && <p role="status" className={`${styles.formStatus} ${styles.registrationStatus}`}>{language === "sw" ? "Email na namba ya simu zimethibitishwa. Akaunti yako imefunguliwa; ingia ili kuendelea." : "Your email and phone number are verified. Your account is ready; sign in to continue."}</p>}

          <form onSubmit={handleSubmit} className={styles.formStack}>
            {tab === "register" && <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="auth-name">{t(language, "auth", "fullName")}</label>
              <input id="auth-name" className={styles.textInput} type="text" autoComplete="name" required placeholder={language === "sw" ? "mf. Amina Khalid" : "e.g. Amina Khalid"} value={form.name} onChange={(event) => update("name", event.target.value)} />
            </div>}

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="auth-email">{t(language, "auth", "email")}</label>
              <input id="auth-email" className={styles.textInput} type="email" autoComplete="email" required placeholder="you@email.com" value={form.email} onChange={(event) => update("email", event.target.value)} />
            </div>

            {tab === "register" && <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="auth-phone">{t(language, "auth", "phone")}</label>
              <input id="auth-phone" className={styles.textInput} type="tel" autoComplete="tel" required placeholder="+255 712 345 678" value={form.phone} onChange={(event) => update("phone", event.target.value)} />
            </div>}

            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="auth-password">{t(language, "auth", "password")}</label>
              <div className={styles.inputWithToggle}>
                <input id="auth-password" className={styles.textInput} type={showPassword ? "text" : "password"} autoComplete={tab === "login" ? "current-password" : "new-password"} required minLength={tab === "register" ? 12 : undefined} placeholder="••••••••" value={form.password} onChange={(event) => update("password", event.target.value)} />
                <button type="button" className={styles.passwordToggle} onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? copy.hidePassword : copy.showPassword} aria-controls="auth-password">
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {tab === "register" && <PasswordStrength password={form.password} language={language} />}
            </div>

            {tab === "register" && <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="auth-confirm-password">{t(language, "auth", "confirmPassword")}</label>
              <div className={styles.inputWithToggle}>
                <input id="auth-confirm-password" className={styles.textInput} type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" required minLength={12} placeholder="••••••••" value={form.confirm} onChange={(event) => update("confirm", event.target.value)} />
                <button type="button" className={styles.passwordToggle} onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? copy.hidePassword : copy.showPassword} aria-controls="auth-confirm-password">
                  {showConfirmPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>}

            {tab === "login" && <Link href="/reset-password" className={styles.formLink}>{copy.forgotPassword}</Link>}
            {error && <p role="alert" className={styles.formError}>{error}</p>}
            <button type="submit" disabled={loading || !passwordReady} className={styles.submitButton}>
              {loading ? <><ApexLoader variant="inline" size={22} />{tab === "login" ? t(language, "auth", "signingIn") : t(language, "auth", "creatingAccount")}</> : tab === "login" ? t(language, "auth", "login") : t(language, "auth", "register")}
            </button>
          </form>

          <p className={styles.modePrompt}>
            {tab === "login" ? copy.noAccount : copy.haveAccount}{" "}
            <button type="button" onClick={() => changeTab(tab === "login" ? "register" : "login")} className={styles.inlineAction}>
              {tab === "login" ? t(language, "auth", "register") : t(language, "auth", "login")}
            </button>
          </p>
        </>}
      </div>
    </AuthLayout>
  );
}
