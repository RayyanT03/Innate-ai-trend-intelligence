"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface PrintTriggerProps {
  /** When true, automatically fire the print dialog once images are ready. */
  autoPrint?: boolean;
}

/**
 * Floating "Download PDF" control for the export route. Before invoking the
 * browser print dialog it waits for every <img> to decode (with a global
 * timeout) so the generated PDF never contains blank image boxes. Hidden in
 * the printed output via `.no-print`.
 */
export default function PrintTrigger({ autoPrint = false }: PrintTriggerProps) {
  const [preparing, setPreparing] = useState(false);
  const firedRef = useRef(false);

  const print = useCallback(async () => {
    setPreparing(true);
    try {
      const imgs = Array.from(document.querySelectorAll("img"));
      const decoded = Promise.all(
        imgs.map((img) =>
          img.complete && img.naturalWidth > 0
            ? Promise.resolve()
            : img.decode().catch(() => undefined)
        )
      );
      // Never let a slow/hung remote host block the dialog.
      await Promise.race([
        decoded,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    } finally {
      setPreparing(false);
      window.print();
    }
  }, []);

  useEffect(() => {
    if (!autoPrint || firedRef.current) return;
    firedRef.current = true;
    // Defer to allow fonts/layout to settle before decoding images.
    const timer = setTimeout(() => {
      void print();
    }, 600);
    return () => clearTimeout(timer);
  }, [autoPrint, print]);

  return (
    <button
      type="button"
      onClick={print}
      disabled={preparing}
      className="no-print fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-full bg-[#0a2e1f] px-5 py-3 text-[11px] font-bold uppercase tracking-[0.22em] text-white shadow-lg transition-opacity hover:opacity-90 disabled:opacity-60"
    >
      {preparing ? "Preparing…" : "Download PDF"}
    </button>
  );
}
