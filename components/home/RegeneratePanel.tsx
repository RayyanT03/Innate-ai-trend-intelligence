"use client";

import HubRegeneratePanel from "@/components/hubs/HubRegeneratePanel";
import type { SectionRegenerationOptions } from "@/types/regeneration";

interface RegeneratePanelProps {
  sectionId: string;
  sectionDescription: string;
  onGenerate: (options: SectionRegenerationOptions) => void;
  onCancel: () => void;
}

export default function RegeneratePanel({
  sectionId,
  sectionDescription,
  onGenerate,
  onCancel,
}: RegeneratePanelProps) {
  return (
    <HubRegeneratePanel
      sectionId={sectionId}
      sectionDescription={sectionDescription}
      onGenerate={onGenerate}
      onCancel={onCancel}
      apiBasePath="/api/home"
      panelTestIdPrefix="regenerate-panel"
      generateButtonTestId="regenerate-panel-generate"
      sourceModeNamePrefix="source-mode"
    />
  );
}
