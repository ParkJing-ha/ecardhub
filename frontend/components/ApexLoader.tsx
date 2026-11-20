"use client";

import { useEffect, useState } from "react";
import styles from "./ApexLoader.module.css";

export type ApexLoaderVariant = "full" | "inline" | "success";
export function DelayedApexLoader() {
  const [visible, setVisible] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setVisible(true), 300); return () => clearTimeout(timer); }, []);
  return visible ? <ApexLoader variant="full" /> : null;
}

export function ApexLoader({ variant = "full", size, visible = true, label = "Loading", busy = visible }: { variant?: ApexLoaderVariant; size?: number; visible?: boolean; label?: string; busy?: boolean }) {
  const rootStyle = size ? ({ "--loader-size": `${size}px` } as React.CSSProperties) : undefined;
  return (
    <div className={`${variant === "full" ? styles.full : ""} ${variant === "full" && !visible ? styles.hidden : ""}`} role="status" aria-busy={busy} aria-label={label} aria-hidden={variant === "full" && !visible}>
      <div className={`${styles.root} ${variant === "inline" ? styles.inline : ""} ${variant === "success" ? styles.success : ""}`} style={rootStyle}>
        <div className={styles.art} aria-hidden="true"><div className={styles.envelope}><div className={styles.card}><svg className={styles.qr} viewBox="0 0 21 21"><rect className={styles.qrBg} width="21" height="21" rx="2"/><path d="M2 2h6v6H2zM3.5 3.5v3h3v-3zM13 2h6v6h-6zM14.5 3.5v3h3v-3zM2 13h6v6H2zM3.5 14.5v3h3v-3zM10 2h1.5v1.5H10zM9 5h2v1.5H9zM10 8h2v2h-2zM13 10h2v1.5h-2zM17 10h2v2h-2zM9 12h2v2H9zM12 14h2v2h-2zM16 14h3v1.5h-3zM10 17h1.5v2H10zM13 18h2v1h-2zM17 17h2v2h-2z" /></svg><span className={styles.scan} /></div><div className={styles.pocket} /><div className={styles.flap} /><svg className={styles.check} viewBox="0 0 32 32"><path d="m5 16 7 7L27 8" /></svg></div></div>
        {variant !== "inline" && <div className={styles.wordmark}>APEXKADI<span className={styles.dots} /></div>}
      </div>
    </div>
  );
}
