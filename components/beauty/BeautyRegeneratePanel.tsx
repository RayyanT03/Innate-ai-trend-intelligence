"use client";

import HubRegeneratePanel from "@/components/hubs/HubRegeneratePanel";
import type { SectionRegenerationOptions } from "@/types/regeneration";

const SKIN_BODY_IDS = new Set<string>([]);

interface BeautyRegeneratePanelProps {
  sectionId: string;
  sectionDescription: string;
  onGenerate: (options: SectionRegenerationOptions) => void;
  onCancel: () => void;
}

export default function BeautyRegeneratePanel({
  sectionId,
  sectionDescription,
  onGenerate,
  onCancel,
}: BeautyRegeneratePanelProps) {
  const apiBasePath = SKIN_BODY_IDS.has(sectionId)
    ? "/api/beauty-skin-body"
    : "/api/beauty";

  return (
    <HubRegeneratePanel
      sectionId={sectionId}
      sectionDescription={sectionDescription}
      onGenerate={onGenerate}
      onCancel={onCancel}
      apiBasePath={apiBasePath}
      panelTestIdPrefix="beauty-regenerate-panel"
      generateButtonTestId="beauty-regenerate-panel-generate"
      sourceModeNamePrefix="beauty-source-mode"
    />
  );
}
