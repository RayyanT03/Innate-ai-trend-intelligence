"use client";

import TrendSection from "@/components/home/TrendSection";
import type { HubSectionProps } from "@/components/hubs/HubPageClient";
import AtlasSectionFrame from "./AtlasSectionFrame";

/**
 * SectionComponent adapter for HubPageClient. Wraps the unmodified production
 * TrendSection in an AtlasSectionFrame keyed on this section's id, so the
 * sidebar can toggle visibility while preserving TrendSection's internal
 * state (refresh polling, edit buffers, open modals).
 */
export default function AtlasHomeTrendSection(props: HubSectionProps) {
  return (
    <AtlasSectionFrame sectionId={props.section.id}>
      <TrendSection {...props} />
    </AtlasSectionFrame>
  );
}
