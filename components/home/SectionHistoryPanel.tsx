"use client";

import HubSectionHistoryPanel from "@/components/hubs/HubSectionHistoryPanel";

interface SectionHistoryPanelProps {
  sectionId: string;
  isOpen: boolean;
  onVersionSwitch: (version: string) => void;
}

export default function SectionHistoryPanel({
  sectionId,
  isOpen,
  onVersionSwitch,
}: SectionHistoryPanelProps) {
  return (
    <HubSectionHistoryPanel
      sectionId={sectionId}
      isOpen={isOpen}
      onVersionSwitch={onVersionSwitch}
      apiBasePath="/api/home"
    />
  );
}
