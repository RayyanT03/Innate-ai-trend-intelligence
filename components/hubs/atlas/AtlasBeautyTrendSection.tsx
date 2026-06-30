"use client";

import BeautyTrendSection from "@/components/beauty/BeautyTrendSection";
import type { HubSectionProps } from "@/components/hubs/HubPageClient";
import AtlasSectionFrame from "./AtlasSectionFrame";

/**
 * Beauty-side adapter — same shape as AtlasHomeTrendSection, but renders
 * BeautyTrendSection so beauty-specific styling and modals are preserved.
 */
export default function AtlasBeautyTrendSection(props: HubSectionProps) {
  return (
    <AtlasSectionFrame sectionId={props.section.id}>
      <BeautyTrendSection {...props} />
    </AtlasSectionFrame>
  );
}
