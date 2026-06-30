"use client";

import HubSectionHistoryPanel from "@/components/hubs/HubSectionHistoryPanel";

const SKIN_BODY_IDS = new Set<string>([]);

interface BeautySectionHistoryPanelProps {
  sectionId: string;
  isOpen: boolean;
  onVersionSwitch: (version: string) => void;
}

export default function BeautySectionHistoryPanel({
  sectionId,
  isOpen,
  onVersionSwitch,
}: BeautySectionHistoryPanelProps) {
  const apiBasePath = SKIN_BODY_IDS.has(sectionId)
    ? "/api/beauty-skin-body"
    : "/api/beauty";

  return (
    <HubSectionHistoryPanel
      sectionId={sectionId}
      isOpen={isOpen}
      onVersionSwitch={onVersionSwitch}
      apiBasePath={apiBasePath}
    />
  );
}
