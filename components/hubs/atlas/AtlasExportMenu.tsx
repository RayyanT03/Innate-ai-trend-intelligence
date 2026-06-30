"use client";

import { useEffect, useRef, useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import { useAtlasActive } from "./AtlasActiveContext";

interface AtlasExportMenuProps {
  hub: "home" | "beauty";
}

/**
 * Sidebar export control (visible to all viewers). Offers a beautiful PDF
 * (browser print of the `/export/[hub]` route) and an editable PPTX for Canva
 * (downloaded from `/api/export/hub/pptx`). The "current view" PDF honors the
 * active Atlas section; the full-report options export the whole hub.
 */
export default function AtlasExportMenu({ hub }: AtlasExportMenuProps) {
  const { activeId } = useAtlasActive();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const exportableSection =
    activeId && activeId !== "coming-soon" ? activeId : undefined;

  const openPdf = (section?: string) => {
    const params = new URLSearchParams({ autoprint: "1" });
    if (section) params.set("section", section);
    window.open(`/export/${hub}?${params.toString()}`, "_blank", "noopener");
    setOpen(false);
  };

  return (
    <div className="relative flex-shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Export"
        title="Export"
        data-testid="hub-export-trigger"
        className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
          open
            ? "border-primary/40 bg-primary/5 text-primary"
            : "border-primary/15 text-primary/45 hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
        }`}
      >
        <MaterialIcon name="ios_share" className="text-[18px]" />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="hub-export-menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-60 overflow-hidden rounded-md border border-primary/15 bg-white shadow-xl"
        >
          <p className="border-b border-primary/10 px-3 py-2 text-[8px] font-bold uppercase tracking-[0.24em] text-primary/35">
            Beautiful PDF
          </p>
          {exportableSection && (
            <ExportMenuItem
              icon="picture_as_pdf"
              label="This section"
              testid="export-pdf-section"
              onClick={() => openPdf(exportableSection)}
            />
          )}
          <ExportMenuItem
            icon="menu_book"
            label="Full report"
            testid="export-pdf-full"
            onClick={() => openPdf()}
          />

          <p className="border-y border-primary/10 px-3 py-2 text-[8px] font-bold uppercase tracking-[0.24em] text-primary/35">
            Edit in Canva
          </p>
          <a
            href={`/api/export/hub/pptx?hub=${hub}`}
            data-testid="export-pptx"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 text-[11px] font-medium text-primary/80 transition-colors hover:bg-primary/5 hover:text-primary"
          >
            <MaterialIcon name="slideshow" className="text-base text-clay" />
            <span>Download for Canva (.pptx)</span>
          </a>
        </div>
      )}
    </div>
  );
}

function ExportMenuItem({
  icon,
  label,
  testid,
  onClick,
}: {
  icon: string;
  label: string;
  testid: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-testid={testid}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[11px] font-medium text-primary/80 transition-colors hover:bg-primary/5 hover:text-primary"
    >
      <MaterialIcon name={icon} className="text-base text-clay" />
      <span>{label}</span>
    </button>
  );
}
