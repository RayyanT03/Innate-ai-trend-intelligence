"use client";

import HubPageClient from "@/components/hubs/HubPageClient";
import HubSearchClient from "@/components/hubs/HubSearchClient";
import IntelligentThemesSection from "@/components/hubs/IntelligentThemesSection";
import BeautyRegeneratePanel from "@/components/beauty/BeautyRegeneratePanel";
import BeautySectionHistoryPanel from "@/components/beauty/BeautySectionHistoryPanel";
import { ComingSoonSectionInner } from "@/components/home/ComingSoonSection";
import {
  BEAUTY_AGENT_SDK_CATEGORIES,
  BEAUTY_AGENT_SDK_SECTION_IDS,
} from "@/lib/beauty-agent-sdk-categories";
import type { HomeData } from "@/types/home";
import { getSectionThumbImageUrl } from "@/lib/fallback-images";
import AtlasShell from "./AtlasShell";
import AtlasSectionFrame from "./AtlasSectionFrame";
import AtlasBeautyTrendSection from "./AtlasBeautyTrendSection";
import type { AtlasSidebarItem } from "./AtlasSidebar";

interface AtlasBeautyClientProps {
  initialSections: HomeData;
  initialActiveId?: string;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
}

export default function AtlasBeautyClient({
  initialSections,
  initialActiveId,
  readOnly = false,
  canUseGlobalControls,
  canManageCardPoolControls,
}: AtlasBeautyClientProps) {
  const sustainedSection = initialSections.find(
    (s) => s.id === "sustained-themes"
  );
  const emergingSection = initialSections.find(
    (s) => s.id === "emerging-themes"
  );

  const categorySections = initialSections.filter((section) =>
    (BEAUTY_AGENT_SDK_SECTION_IDS as readonly string[]).includes(section.id)
  );
  const missingCategoryIds = BEAUTY_AGENT_SDK_SECTION_IDS.filter(
    (sectionId) => !categorySections.some((section) => section.id === sectionId)
  );

  const items: AtlasSidebarItem[] = [];
  if (sustainedSection && emergingSection) {
    items.push({
      id: "intelligent-themes",
      title: "Intelligent Themes",
      subtitle: "Sustained macro drivers & emerging growth signals",
      thumb: getSectionThumbImageUrl(
        [...sustainedSection.trends, ...emergingSection.trends],
        "beauty",
        "intelligent-themes"
      ),
      count:
        sustainedSection.trends.length + emergingSection.trends.length,
      group: "themes",
    });
  }
  categorySections.forEach((section, i) => {
    items.push({
      id: section.id,
      title: section.title,
      subtitle: section.subtitle,
      thumb: getSectionThumbImageUrl(section.trends, "beauty", section.id),
      count: section.trends.length,
      group: "categories",
      index: i + 1,
    });
  });
  if (missingCategoryIds.length > 0) {
    items.push({
      id: "coming-soon",
      title: "Coming Soon",
      subtitle: "Categories pending first generation",
      thumb: "",
      count: missingCategoryIds.length,
      group: "coming-soon",
    });
  }

  return (
    <HubSearchClient activeHub="beauty">
      <AtlasShell
        hubLabel="Beauty"
        items={items}
        hub="beauty"
        initialActiveId={initialActiveId}
      >
        {sustainedSection && emergingSection && (
          <AtlasSectionFrame sectionId="intelligent-themes">
            <IntelligentThemesSection
              sustainedSection={sustainedSection}
              emergingSection={emergingSection}
              apiBasePath="/api/beauty"
              deepDiveCategory="beauty"
              RegeneratePanelComponent={BeautyRegeneratePanel}
              HistoryPanelComponent={BeautySectionHistoryPanel}
              readOnly={readOnly}
              canUseGlobalControls={canUseGlobalControls}
              canManageCardPoolControls={canManageCardPoolControls}
            />
          </AtlasSectionFrame>
        )}

        {categorySections.length > 0 && (
          <div className="max-w-7xl mx-auto px-6 mt-12">
            <HubPageClient
              initialSections={categorySections}
              apiBasePath="/api/beauty"
              SectionComponent={AtlasBeautyTrendSection}
              readOnly={readOnly}
              canUseGlobalControls={canUseGlobalControls}
              canManageCardPoolControls={canManageCardPoolControls}
            />
          </div>
        )}

        {missingCategoryIds.length > 0 && (
          <AtlasSectionFrame sectionId="coming-soon">
            <ComingSoonSectionInner
              missingSectionIds={missingCategoryIds}
              categories={BEAUTY_AGENT_SDK_CATEGORIES}
            />
          </AtlasSectionFrame>
        )}
      </AtlasShell>
    </HubSearchClient>
  );
}
