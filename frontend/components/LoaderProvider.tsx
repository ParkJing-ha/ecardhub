"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ApexLoader } from "./ApexLoader";

type LoaderApi = { showLoader: () => void; hideLoader: () => void; showSuccess: () => void };
const LoaderContext = createContext<LoaderApi | null>(null);

export function LoaderProvider({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  const [overlayMounted, setOverlayMounted] = useState(false);
  const [success, setSuccess] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownAt = useRef(0);
  const pathname = usePathname();
  const showLoader = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setSuccess(false);
    timer.current = setTimeout(() => { shownAt.current = Date.now(); setOverlayMounted(true); setShown(true); }, 300);
  }, []);
  const hideLoader = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setShown((visible) => {
      if (!visible) return false;
      const wait = Math.max(0, 500 - (Date.now() - shownAt.current));
      setTimeout(() => { setShown(false); setTimeout(() => setOverlayMounted(false), 200); }, wait);
      return true;
    });
  }, []);
  const showSuccess = useCallback(() => { if (timer.current) clearTimeout(timer.current); setShown(false); setSuccess(true); setTimeout(() => setSuccess(false), 1800); }, []);

  useEffect(() => { hideLoader(); }, [pathname, hideLoader]);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!link || link.hasAttribute("download") || (link as HTMLAnchorElement).target === "_blank") return;
      const url = new URL((link as HTMLAnchorElement).href, window.location.href);
      if (url.origin === window.location.origin && url.pathname !== window.location.pathname) showLoader();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [showLoader]);

  const value = useMemo(() => ({ showLoader, hideLoader, showSuccess }), [showLoader, hideLoader, showSuccess]);
  return <LoaderContext.Provider value={value}>{children}{overlayMounted && <ApexLoader variant="full" visible={shown} />} {success && <div className="apex-success-overlay"><ApexLoader variant="success" /></div>}</LoaderContext.Provider>;
}

export function useLoader() {
  const value = useContext(LoaderContext);
  if (!value) throw new Error("useLoader must be used inside LoaderProvider");
  return value;
}
