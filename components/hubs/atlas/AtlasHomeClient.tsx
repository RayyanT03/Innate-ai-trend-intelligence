"use client";

import HubPageClient from "@/components/hubs/HubPageClient";
import HubSearchClient from "@/components/hubs/HubSearchClient";
import IntelligentThemesSection from "@/components/hubs/IntelligentThemesSection";
import RegeneratePanel from "@/components/home/RegeneratePanel";
import SectionHistoryPanel from "@/components/home/SectionHistoryPanel";
import { ComingSoonSectionInner } from "@/components/home/ComingSoonSection";
import {
  HOME_AGENT_SDK_CATEGORIES,
  HOME_AGENT_SDK_SECTION_IDS,
} from "@/lib/home-agent-sdk-categories";
import type { HomeData } from "@/types/home";
import { getSectionThumbImageUrl } from "@/lib/fallback-images";
import AtlasShell from "./AtlasShell";
import AtlasSectionFrame from "./AtlasSectionFrame";
import AtlasHomeTrendSection from "./AtlasHomeTrendSection";
import type { AtlasSidebarItem } from "./AtlasSidebar";

interface AtlasHomeClientProps {
  initialSections: HomeData;
  initialActiveId?: string;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
}

export default function AtlasHomeClient({
  initialSections,
  initialActiveId,
  readOnly = false,
  canUseGlobalControls,
  canManageCardPoolControls,
}: AtlasHomeClientProps) {
  const sustainedSection = initialSections.find(
    (s) => s.id === "sustained-themes"
  );
  const emergingSection = initialSections.find(
    (s) => s.id === "emerging-themes"
  );

  // Render every non-theme section as a category (covers generated agent-SDK
  // categories and the bundled example/seed sections). "Coming Soon" is
  // suppressed so the demo only shows populated sections.
  const themeSectionIds = new Set(["sustained-themes", "emerging-themes"]);
  const categorySections = initialSections.filter(
    (section) => !themeSectionIds.has(section.id)
  );
  const missingCategoryIds: string[] = [];

  const items: AtlasSidebarItem[] = [];
  if (sustainedSection && emergingSection) {
    items.push({
      id: "intelligent-themes",
      title: "Intelligent Themes",
      subtitle: "Sustained macro drivers & emerging growth signals",
      thumb: getSectionThumbImageUrl(
        [...sustainedSection.trends, ...emergingSection.trends],
        "home",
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
      thumb: getSectionThumbImageUrl(section.trends, "home", section.id),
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
    <HubSearchClient activeHub="home">
      <AtlasShell
        hubLabel="Consumer Trends"
        items={items}
        hub="home"
        initialActiveId={initialActiveId}
      >
        {sustainedSection && emergingSection && (
          <AtlasSectionFrame sectionId="intelligent-themes">
            <IntelligentThemesSection
              sustainedSection={sustainedSection}
              emergingSection={emergingSection}
              apiBasePath="/api/home"
              deepDiveCategory="home"
              RegeneratePanelComponent={RegeneratePanel}
              HistoryPanelComponent={SectionHistoryPanel}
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
              apiBasePath="/api/home"
              SectionComponent={AtlasHomeTrendSection}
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
              categories={HOME_AGENT_SDK_CATEGORIES}
            />
          </AtlasSectionFrame>
        )}
      </AtlasShell>
    </HubSearchClient>
  );
}
