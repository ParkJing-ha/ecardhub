"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAppPreferences } from "../AppPreferencesProvider";
import { Icon, icons } from "./icons";

type CameraState = "idle" | "starting" | "scanning";

export function QRScanner({
  disabled,
  onScan,
}: {
  disabled: boolean;
  onScan: (code: string) => void;
}) {
  const { language } = useAppPreferences();
  const sw = language === "sw";
  const [state, setState] = useState<CameraState>("idle");
  const [error, setError] = useState("");
  const [hasScanned, setHasScanned] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const sessionRef = useRef(0);

  const releaseCamera = useCallback(() => {
    // Invalidates pending permission/import/play promises as well as the frame loop.
    sessionRef.current += 1;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    releaseCamera();
    setState("idle");
  }, [releaseCamera]);

  useEffect(() => {
    if (!disabled) return;
    // Manual verification also pauses the scanner until that request completes.
    let active = true;
    queueMicrotask(() => { if (active) stop(); });
    return () => { active = false; };
  }, [disabled, stop]);

  useEffect(() => {
    const hideCamera = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hideCamera);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hideCamera);
      window.removeEventListener("pagehide", stop);
      releaseCamera();
    };
  }, [releaseCamera, stop]);

  const start = async () => {
    if (disabled || state !== "idle") return;
    setError("");

    if (!window.isSecureContext) {
      setError(sw
        ? "Fungua tovuti kwa HTTPS ili kutumia kamera. Unaweza kuandika code hapa chini."
        : "Open this site over HTTPS to use the camera. You can enter the code below instead.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(sw
        ? "Kivinjari hiki hakiruhusu kamera. Tumia kivinjari kingine au andika code hapa chini."
        : "Camera access is unavailable in this browser. Try another browser or enter the code below.");
      return;
    }

    const session = ++sessionRef.current;
    setState("starting");
    try {
      // Load the decoder only when requested; works without native BarcodeDetector support.
      const { default: decodeQR } = await import("jsqr");
      if (session !== sessionRef.current) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (session !== sessionRef.current) return;

      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas unavailable");
      setState("scanning");
      let lastFrame = 0;
      const scanFrame = (time: number) => {
        if (session !== sessionRef.current) return;
        try {
          // Limit work on mobile devices while keeping enough detail for printed cards.
          if (time - lastFrame >= 150 && video.readyState >= 2 && video.videoWidth) {
            lastFrame = time;
            const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
            const result = decodeQR(pixels.data, pixels.width, pixels.height);
            if (result?.data.trim()) {
              // Stop before submitting so a card held in view cannot create a request loop.
              stop();
              setHasScanned(true);
              onScan(result.data.trim());
              return;
            }
          }
          frameRef.current = requestAnimationFrame(scanFrame);
        } catch {
          stop();
          setError(sw
            ? "Kamera imeshindwa kusoma picha. Jaribu tena au andika code hapa chini."
            : "The camera could not read the image. Try again or enter the code below.");
        }
      };
      frameRef.current = requestAnimationFrame(scanFrame);
    } catch (failure) {
      if (session !== sessionRef.current) return;
      stop();
      const name = failure instanceof Error ? failure.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setError(sw
          ? "Ruhusu kamera kwenye mipangilio ya kivinjari, kisha jaribu tena. Unaweza pia kuandika code."
          : "Allow camera access in your browser settings, then try again. You can also enter the code.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError(sw ? "Kamera haijapatikana. Andika code hapa chini." : "No camera was found. Enter the code below.");
      } else if (name === "NotReadableError") {
        setError(sw
          ? "Kamera inatumiwa au haipatikani. Funga programu nyingine inayotumia kamera na ujaribu tena."
          : "The camera is busy or unavailable. Close other apps using it and try again.");
      } else {
        setError(sw
          ? "Kamera haijafunguka. Jaribu tena au andika code hapa chini."
          : "Unable to open the camera. Try again or enter the code below.");
      }
    }
  };

  return (
    <div className="mb-5 space-y-3">
      <div className="relative flex min-h-56 items-center justify-center overflow-hidden rounded-xl border border-dashed border-accent/40 bg-[#0d0b1e]">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          aria-label={sw ? "Kamera ya kuscan QR" : "QR scanner camera"}
          className={state === "scanning" ? "max-h-80 w-full object-contain" : "hidden"}
        />
        {state !== "scanning" && (
          <div className="flex flex-col items-center gap-3 p-6 text-center text-white/80">
            <Icon d={icons.qr} size={46} />
            <p className="text-sm" role="status">
              {state === "starting"
                ? (sw ? "Kamera inafunguka… Ruhusu kamera ukiulizwa." : "Opening camera… Allow camera access when prompted.")
                : (sw ? "Scan QR iliyo kwenye simu au kadi iliyochapishwa." : "Scan a QR from a phone screen or printed card.")}
            </p>
          </div>
        )}
      </div>
      {state === "scanning" && (
        <p className="text-sm text-muted-foreground" role="status">
          {sw ? "Elekeza kamera kwenye QR. Uhakiki utafanyika moja kwa moja." : "Point the camera at the QR. It will be verified automatically."}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <button
        type="button"
        className="btn-gold flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 py-3 disabled:opacity-50"
        disabled={state === "idle" && disabled}
        onClick={state === "idle" ? start : stop}
      >
        <Icon d={state === "idle" ? icons.camera : icons.x} />
        {state !== "idle"
          ? (sw ? "Funga kamera" : "Close camera")
          : hasScanned
            ? (sw ? "Scan kadi inayofuata" : "Scan next card")
            : (sw ? "Fungua kamera" : "Open camera")}
      </button>
    </div>
  );
}
