"use client";

import type { ReactNode } from "react";
import { useAtlasActive } from "./AtlasActiveContext";

interface AtlasSectionFrameProps {
  sectionId: string;
  children: ReactNode;
}

/**
 * Wraps a production section component (IntelligentThemesSection, TrendSection,
 * ComingSoonSectionInner, etc.) so that it stays mounted in the DOM at all
 * times — preserving its internal state, polling intervals, edit buffers, and
 * modal visibility — but is visually shown only when the Atlas sidebar's
 * activeId matches this frame's sectionId.
 *
 * State preservation is the entire reason this is display:none rather than
 * conditional rendering: TrendSection has refresh polling and unsaved-edit
 * buffers that must survive a sidebar switch.
 */
export default function AtlasSectionFrame({
  sectionId,
  children,
}: AtlasSectionFrameProps) {
  const { activeId } = useAtlasActive();
  const isActive = activeId === sectionId;
  return (
    <div
      data-atlas-section={sectionId}
      data-atlas-active={isActive ? "true" : "false"}
      className="data-[atlas-active=false]:hidden"
    >
      {children}
    </div>
  );
}
