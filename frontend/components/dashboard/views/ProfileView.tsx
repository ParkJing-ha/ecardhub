import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAppPreferences } from "@/components/AppPreferencesProvider";
import type { PublicUser } from "@/utils/types";
import { SectionHeader } from "../ui";
import { ApexLoader } from "@/components/ApexLoader";

export function ProfileView({ user, onUpdated }: { user: PublicUser; onUpdated: (user: PublicUser) => void }) {
  const router = useRouter();
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone_number);
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const contactChanged = email.trim() !== user.email || phone.trim() !== user.phone_number;
  const inputClass = "min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-foreground";

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    const payload: Record<string, string> = { full_name: name.trim() };
    if (email.trim() !== user.email) payload.email = email.trim();
    if (phone.trim() !== user.phone_number) payload.phone_number = phone.trim();
    if (contactChanged) payload.current_password = currentPassword;
    try {
      const response = await fetch("/api/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(Object.values(data).flatMap((value) => Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : []).join(" ") || "Unable to save profile.");
      onUpdated(data);
      setEditing(false); setCurrentPassword("");
      setMessage(sw ? "Taarifa zimehifadhiwa. Tumia email iliyoonyeshwa kuingia." : "Profile saved. Use the displayed email address to sign in.");
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save profile.");
    } finally { setBusy(false); }
  }

  return (
    <div style={{ maxWidth: 860 }}>
      <SectionHeader title={sw ? "Wasifu Wangu" : "My Profile"} />
      {message && <p role="status" className="mb-4 text-sm">{message}</p>}
      {!editing && <button type="button" className="btn-gold mb-4 min-h-11 rounded-md px-4" onClick={() => {
        setName(user.full_name); setEmail(user.email); setPhone(user.phone_number); setCurrentPassword(""); setError(""); setMessage(""); setEditing(true);
      }}>{sw ? "Hariri taarifa" : "Edit profile"}</button>}
      {editing && <form onSubmit={save} className="card-base mb-5 grid gap-3 p-5" style={{ maxWidth: 540 }}>
        <label htmlFor="profile-name" className="text-sm">{sw ? "Jina kamili" : "Full name"}</label>
        <input id="profile-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={150} disabled={busy} className={inputClass} />
        <label htmlFor="profile-email" className="text-sm">Email</label>
        <input id="profile-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} readOnly={Boolean(user.two_factor_enabled)} disabled={busy} className={inputClass} />
        {user.two_factor_enabled && <p className="text-xs text-muted-foreground">{sw ? "Ili kubadili email, thibitisha kuzima 2FA kwanza kwenye Mipangilio ya Akaunti." : "To change your email, confirm disabling 2FA in Account Settings first."}</p>}
        <label htmlFor="profile-phone" className="text-sm">{sw ? "Namba ya simu" : "Phone number"}</label>
        <input id="profile-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={30} disabled={busy} className={inputClass} />
        {contactChanged && <>
          <label htmlFor="profile-current-password" className="text-sm">{sw ? "Password ya sasa" : "Current password"}</label>
          <input id="profile-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required maxLength={128} disabled={busy} className={inputClass} />
          <p className="text-xs text-muted-foreground">{sw ? "Password ya sasa inahitajika kubadili email au namba ya simu. Codes za zamani zitafutwa." : "Your current password is required to change contact details. Previous verification codes will be invalidated."}</p>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || !name.trim()} className="btn-gold min-h-11 rounded-md px-4 disabled:opacity-50">{busy && <ApexLoader variant="inline" size={24} />}{busy ? (sw ? "Inahifadhi…" : "Saving…") : (sw ? "Hifadhi" : "Save changes")}</button>
          <button type="button" disabled={busy} className="btn-outline min-h-11 rounded-md px-4" onClick={() => { setEditing(false); setCurrentPassword(""); setError(""); }}>{sw ? "Ghairi" : "Cancel"}</button>
        </div>
      </form>}
      <div
        className="card-base"
        style={{
          padding: 20,
          display: "grid",
          gap: 18,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: "50%",
              background: "linear-gradient(135deg, var(--accent), #7c5cbf)",
              color: "var(--accent-foreground)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 18,
            }}
          >
            {(user.full_name || user.email || "U")
              .split(/\s|@/)
              .filter(Boolean)
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <h3
              style={{
                margin: 0,
                color: "var(--foreground)",
                fontSize: 20,
                overflowWrap: "anywhere",
              }}
            >
              {user.full_name || "User"}
            </h3>
            <p
              style={{
                margin: "4px 0 0",
                color: "var(--muted-foreground)",
                overflowWrap: "anywhere",
              }}
            >
              {user.email}
            </p>
          </div>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <ProfileField label="Full Name" value={user.full_name || "-"} />
          <ProfileField label="Email" value={user.email || "-"} />
          <ProfileField label="Phone" value={user.phone_number || "-"} />
          <ProfileField label="Role" value={user.role.replace("_", " ")} />
        </div>
      </div>
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 14,
        background: "var(--secondary)",
      }}
    >
      <div
        style={{
          color: "var(--muted-foreground)",
          fontSize: 11,
          textTransform: "uppercase",
          fontWeight: 700,
        }}
      >
        {label}
      </div>
      <div
        style={{
          color: "var(--foreground)",
          marginTop: 6,
          fontWeight: 600,
          overflowWrap: "anywhere",
          textTransform: label === "Role" ? "capitalize" : undefined,
        }}
      >
        {value}
      </div>
    </div>
  );
}
