"use client";

import { useEffect, useRef, useState } from "react";
import { CameraOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** The browser's built-in detector (Chrome / Android). Not in TypeScript's DOM types yet. */
type NativeDetector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = { new (options?: { formats?: string[] }): NativeDetector; getSupportedFormats?: () => Promise<string[]> };

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

/**
 * Camera barcode scanner. Uses the browser's BarcodeDetector where available and falls back to
 * ZXing (iPhone Safari), which is only downloaded when needed. Stays open for several scans;
 * the same code is ignored for 1.5 s so one box isn't counted twice by accident.
 * USB/Bluetooth scanners don't need this: they type into the search box like a keyboard.
 */
export function BarcodeScannerDialog({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [error, setError] = useState("");

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let last = { code: "", at: 0 };
    const emit = (code: string) => {
      const now = Date.now();
      if (code === last.code && now - last.at < 1500) return;
      last = { code, at: now };
      navigator.vibrate?.(60);
      onCodeRef.current(code);
    };

    async function start() {
      const video = videoRef.current;
      if (!video) return;
      try {
        const Native = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
        if (Native) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
          if (stopped) return;
          video.srcObject = stream;
          await video.play();
          const supported = (await Native.getSupportedFormats?.()) ?? FORMATS;
          const detector = new Native({ formats: FORMATS.filter((f) => supported.includes(f)) });
          setStatus("scanning");
          timer = setInterval(async () => {
            if (video.readyState < 2) return;
            try {
              const found = await detector.detect(video);
              if (found[0]?.rawValue) emit(found[0].rawValue.trim());
            } catch {
              /* a frame that can't be read — try the next one */
            }
          }, 250);
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          if (stopped) return;
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, video, (result) => {
            if (result) emit(result.getText().trim());
          });
          if (stopped) zxingControls.stop();
          else setStatus("scanning");
        }
      } catch (e) {
        if (stopped) return;
        setStatus("error");
        setError(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Camera access was blocked. Allow the camera for this site in the browser settings, or type the code."
            : "The camera couldn't be started on this device. Type the barcode or SKU instead.",
        );
      }
    }
    void start();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      setStatus("starting");
    };
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} title="Scan a barcode" description="Point the camera at the barcode. Keep scanning — each item is added to the cart.">
      <div className="grid gap-4">
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
          <video ref={videoRef} className="size-full object-cover" muted playsInline />
          {status === "scanning" && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.9)]" aria-hidden />}
          {status === "starting" && (
            <div className="absolute inset-0 flex items-center justify-center text-white">
              <LoaderCircle className="size-6 animate-spin" aria-label="Starting the camera" />
            </div>
          )}
          {status === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white">
              <CameraOff className="size-6" aria-hidden />
              {error}
            </div>
          )}
        </div>
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
