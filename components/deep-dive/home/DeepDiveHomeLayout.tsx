"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { CitationPreviewMetadata } from "@/types/citation-preview";
import HeaderSection from "./HeaderSection";
import HeroSection from "./HeroSection";
import ProofPointsSection from "./ProofPointsSection";
import MarketDynamicsSection from "./MarketDynamicsSection";
import PaletteSection from "./PaletteSection";
import FragranceTrendsSection from "./FragranceTrendsSection";
import DesignSignalsSection from "./DesignSignalsSection";
import LifestyleSection from "./LifestyleSection";
import NewsMediaSection from "./NewsMediaSection";
import RetailerObservationsSection from "./RetailerObservationsSection";
import TradeShowsSection from "./TradeShowsSection";
import SocialTrendsSection from "./SocialTrendsSection";
import SocialGallerySection from "./SocialGallerySection";
import StrategicSoWhatSection from "./StrategicSoWhatSection";
import UploadedPhotosSection from "@/components/deep-dive/shared/UploadedPhotosSection";
import Footer from "@/components/shared/Footer";
import ScrollToTop from "@/components/shared/ScrollToTop";
import RegenerateButton from "@/components/deep-dive/shared/RegenerateButton";
import DeepDiveSectionEditor, {
  type FieldDescriptor,
} from "@/components/deep-dive/shared/DeepDiveSectionEditor";
import CitationPreviewPanel from "@/components/deep-dive/shared/CitationPreviewPanel";
import type { SectionRegenerationOptions } from "@/types/regeneration";
import type { CitationPreviewPayload } from "@/types/citation-preview";

interface DeepDiveHomeLayoutProps {
  data: DeepDiveHomeData;
  slug: string;
  isManager?: boolean;
  activeVersion?: string;
}

// ---------------------------------------------------------------------------
// Field descriptor generators — define editable fields per section
// ---------------------------------------------------------------------------

function getDesignSignalFields(
  data: DeepDiveHomeData
): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.designSignals?.signals?.forEach((signal, i) => {
    fields.push(
      { type: "text", key: `signals.${i}.title`, label: `Signal ${i + 1} — Title` },
      { type: "textarea", key: `signals.${i}.description`, label: `Signal ${i + 1} — Description` },
      {
        type: "image",
        key: `signals.${i}.imageUrl`,
        label: `Signal ${i + 1} — Image`,
        alternativesKey: `signals.${i}.alternativeImages`,
        citationsKey: `signals.${i}.citationUrls`,
      }
    );
  });
  return fields;
}

function getLifestyleFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.lifestyle?.items?.forEach((item, i) => {
    fields.push(
      { type: "text", key: `items.${i}.title`, label: `Item ${i + 1} — Title` },
      { type: "text", key: `items.${i}.source`, label: `Item ${i + 1} — Source` },
      { type: "textarea", key: `items.${i}.quote`, label: `Item ${i + 1} — Quote` }
    );
    if (!item.isCard) {
      fields.push({
        type: "image",
        key: `items.${i}.imageUrl`,
        label: `Item ${i + 1} — Image`,
        alternativesKey: `items.${i}.alternativeImages`,
        citationsKey: `items.${i}.citationUrls`,
      });
    }
  });
  return fields;
}

function getRetailerFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.retailerObservations?.items?.forEach((item, i) => {
    fields.push(
      { type: "text", key: `items.${i}.retailer`, label: `Observation ${i + 1} — Retailer` },
      { type: "text", key: `items.${i}.type`, label: `Observation ${i + 1} — Type` },
      { type: "textarea", key: `items.${i}.observation`, label: `Observation ${i + 1} — Observation` },
      {
        type: "image",
        key: `items.${i}.imageUrl`,
        label: `Observation ${i + 1} — Image`,
        alternativesKey: `items.${i}.alternativeImages`,
        citationsKey: `items.${i}.citationUrls`,
      }
    );
  });
  return fields;
}

function getGalleryFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.socialGallery?.images?.forEach((img, i) => {
    fields.push(
      { type: "text", key: `images.${i}.platform`, label: `Image ${i + 1} — Platform` },
      {
        type: "image",
        key: `images.${i}.imageUrl`,
        label: `Image ${i + 1}`,
        alternativesKey: `images.${i}.alternativeImages`,
        citationsKey: `images.${i}.citationUrls`,
      }
    );
  });
  return fields;
}

function getProofPointFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.proofPoints?.forEach((pp, i) => {
    fields.push(
      { type: "text", key: `${i}.source`, label: `Point ${i + 1} — Source` },
      { type: "textarea", key: `${i}.quote`, label: `Point ${i + 1} — Quote` },
      { type: "text", key: `${i}.citation`, label: `Point ${i + 1} — Citation` }
    );
  });
  return fields;
}

function getMarketDynamicsFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.marketDynamics?.metrics?.forEach((m, i) => {
    fields.push(
      { type: "text", key: `metrics.${i}.label`, label: `Metric ${i + 1} — Label` },
      { type: "text", key: `metrics.${i}.value`, label: `Metric ${i + 1} — Value` },
      { type: "text", key: `metrics.${i}.description`, label: `Metric ${i + 1} — Description` }
    );
  });
  return fields;
}

function getNewsMediaFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];
  data.newsMedia?.items?.forEach((item, i) => {
    fields.push(
      { type: "text", key: `items.${i}.source`, label: `Item ${i + 1} — Source` }
    );
    if (item.isCallout) {
      fields.push(
        { type: "text", key: `items.${i}.calloutTitle`, label: `Item ${i + 1} — Callout Title` },
        { type: "textarea", key: `items.${i}.calloutDescription`, label: `Item ${i + 1} — Callout Description` }
      );
    } else {
      fields.push(
        { type: "textarea", key: `items.${i}.quote`, label: `Item ${i + 1} — Quote` },
        { type: "text", key: `items.${i}.linkText`, label: `Item ${i + 1} — Link Text` },
        { type: "text", key: `items.${i}.articleUrl`, label: `Item ${i + 1} — Article URL` }
      );
    }
  });
  return fields;
}

function getStrategicFields(data: DeepDiveHomeData): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [
    { type: "text", key: "title", label: "Title" },
    { type: "textarea", key: "summary", label: "Summary" },
  ];
  data.strategicSoWhat?.takeaways?.forEach((t, i) => {
    fields.push(
      { type: "textarea", key: `takeaways.${i}.text`, label: `Takeaway ${i + 1}` }
    );
  });
  return fields;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DeepDiveHomeLayout({
  data: initialData,
  slug,
  isManager = false,
  activeVersion,
}: DeepDiveHomeLayoutProps) {
  const [data, setData] = useState(initialData);
  const [citationPreview, setCitationPreview] =
    useState<CitationPreviewPayload | null>(null);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [regeneratingSection, setRegeneratingSection] = useState<string | null>(null);
  const router = useRouter();
  const handleOpenCitations = useCallback((payload: CitationPreviewPayload) => {
    setCitationPreview(payload);
  }, []);

  const handleSave = useCallback(
    async (sectionKey: string, updatedSectionData: Record<string, unknown>) => {
      try {
        const res = await fetch("/api/deep-dive/update-section", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: "home",
            slug,
            sectionKey,
            sectionData: updatedSectionData,
          }),
        });

        if (!res.ok) {
          const err = await res.json();
          console.error("Save failed:", err);
          return;
        }

        // Update local state
        setData((prev) => ({
          ...prev,
          [sectionKey]: updatedSectionData,
        }));
        setEditingSection(null);
        router.refresh();
      } catch (error) {
        console.error("Save error:", error);
      }
    },
    [slug, router]
  );

  const handleRegenerate = useCallback(
    async (sectionKey: string, options: SectionRegenerationOptions) => {
      setRegeneratingSection(sectionKey);

      try {
        const res = await fetch("/api/deep-dive/generate-section", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: "home",
            slug,
            sectionKey,
            ...(options.promptOverride
              ? { promptOverride: options.promptOverride }
              : {}),
            ...(options.sourceGroups !== undefined
              ? { sourceGroups: options.sourceGroups }
              : {}),
          }),
        });

        if (!res.ok) {
          const err = await res.json();
          console.error("Regeneration failed:", err);
          return;
        }

        const result = await res.json();
        setData(result.data);
        router.refresh();
      } catch (error) {
        console.error("Regeneration error:", error);
      } finally {
        setRegeneratingSection(null);
      }
    },
    [slug, router]
  );

  // Helper to create section editor props
  function sectionProps(sectionKey: string, sectionLabel: string, fields?: FieldDescriptor[]) {
    return {
      sectionKey,
      sectionLabel,
      promptEndpoint: `/api/deep-dive/generate-section?category=home&slug=${encodeURIComponent(slug)}&sectionKey=${encodeURIComponent(sectionKey)}`,
      fields,
      sectionData: (data[sectionKey as keyof DeepDiveHomeData] ?? {}) as Record<string, unknown>,
      isEditing: editingSection === sectionKey,
      isRegenerating: regeneratingSection === sectionKey,
      onStartEdit: () => setEditingSection(sectionKey),
      onCancelEdit: () => setEditingSection(null),
      onSave: (updated: Record<string, unknown>) => handleSave(sectionKey, updated),
      onRegenerate: (options: SectionRegenerationOptions) =>
        handleRegenerate(sectionKey, options),
    };
  }

  const hasFragranceColumns = (data.fragranceTrends?.columns?.length || 0) > 0;
  const hasDesignSignals = (data.designSignals?.signals?.length || 0) > 0;
  const hasLifestyleItems = (data.lifestyle?.items?.length || 0) > 0;
  const hasNewsItems = (data.newsMedia?.items?.length || 0) > 0;
  const hasRetailerItems = (data.retailerObservations?.items?.length || 0) > 0;
  const hasTradeShows = (data.tradeShows?.shows?.length || 0) > 0;
  const hasSocialPlatforms = (data.socialTrends?.platforms?.length || 0) > 0;
  const hasSocialGallery = (data.socialGallery?.images?.length || 0) > 0;
  const citationCatalog = data.citationCatalog as
    | Record<string, CitationPreviewMetadata>
    | undefined;

  return (
    <div data-theme="deep-dive-home" className="bg-cream min-h-screen">
      <HeaderSection />
      <HeroSection
        trendLabel={data.trendLabel}
        title={data.title}
        subtitle={data.heroSubtitle}
        heroImageUrl={data.heroImageUrl}
        lastUpdated={data.lastUpdated}
        heroCitationUrls={data.heroCitationUrls}
        citationCatalog={citationCatalog}
        onOpenCitations={handleOpenCitations}
      />
      <main className="relative max-w-[1400px] mx-auto px-8 py-24 space-y-32">
        <div className="absolute top-6 right-8 z-[70]">
          <RegenerateButton
            category="home"
            slug={slug}
            trendName={data.title}
          />
        </div>

        <DeepDiveSectionEditor
          {...sectionProps("proofPoints", "Proof Points", getProofPointFields(data))}
        >
          <ProofPointsSection proofPoints={data.proofPoints} />
        </DeepDiveSectionEditor>

        <DeepDiveSectionEditor
          {...sectionProps("marketDynamics", "Market Dynamics", getMarketDynamicsFields(data))}
        >
          <MarketDynamicsSection
            timestamp={data.marketDynamics.timestamp}
            metrics={data.marketDynamics.metrics}
            citationCatalog={citationCatalog}
            onOpenCitations={handleOpenCitations}
          />
        </DeepDiveSectionEditor>

        <DeepDiveSectionEditor
          {...sectionProps("palette", "Colour Palette")}
        >
          <PaletteSection
            timestamp={data.palette.timestamp}
            colors={data.palette.colors}
          />
        </DeepDiveSectionEditor>

        {hasFragranceColumns ? (
          <DeepDiveSectionEditor
            {...sectionProps("fragranceTrends", "Fragrance Trends")}
          >
            <FragranceTrendsSection
              timestamp={data.fragranceTrends.timestamp}
              columns={data.fragranceTrends.columns}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasDesignSignals ? (
          <DeepDiveSectionEditor
            {...sectionProps("designSignals", "Design Signals", getDesignSignalFields(data))}
          >
            <DesignSignalsSection
              timestamp={data.designSignals.timestamp}
              signals={data.designSignals.signals}
              citationCatalog={citationCatalog}
              onOpenCitations={handleOpenCitations}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasLifestyleItems ? (
          <DeepDiveSectionEditor
            {...sectionProps("lifestyle", "Lifestyle & Culture", getLifestyleFields(data))}
          >
            <LifestyleSection
              timestamp={data.lifestyle.timestamp}
              items={data.lifestyle.items}
              citationCatalog={citationCatalog}
              onOpenCitations={handleOpenCitations}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasNewsItems ? (
          <DeepDiveSectionEditor
            {...sectionProps("newsMedia", "News & Media", getNewsMediaFields(data))}
          >
            <NewsMediaSection
              timestamp={data.newsMedia.timestamp}
              items={data.newsMedia.items}
              citationCatalog={citationCatalog}
              onOpenCitations={handleOpenCitations}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasRetailerItems ? (
          <DeepDiveSectionEditor
            {...sectionProps("retailerObservations", "Retailer Observations", getRetailerFields(data))}
          >
            <RetailerObservationsSection
              timestamp={data.retailerObservations.timestamp}
              items={data.retailerObservations.items}
              citationCatalog={citationCatalog}
              onOpenCitations={handleOpenCitations}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasTradeShows ? (
          <DeepDiveSectionEditor
            {...sectionProps("tradeShows", "Trade Shows & Events")}
          >
            <TradeShowsSection
              timestamp={data.tradeShows.timestamp}
              shows={data.tradeShows.shows}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasSocialPlatforms ? (
          <DeepDiveSectionEditor
            {...sectionProps("socialTrends", "Social Trends")}
          >
            <SocialTrendsSection
              timestamp={data.socialTrends.timestamp}
              platforms={data.socialTrends.platforms}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {hasSocialGallery ? (
          <DeepDiveSectionEditor
            {...sectionProps("socialGallery", "Social Gallery", getGalleryFields(data))}
          >
            <SocialGallerySection
              timestamp={data.socialGallery.timestamp}
              images={data.socialGallery.images}
              citationCatalog={citationCatalog}
              onOpenCitations={handleOpenCitations}
            />
          </DeepDiveSectionEditor>
        ) : null}

        {(data.uploadedPhotos?.photos?.length || isManager) ? (
          <UploadedPhotosSection
            category="home"
            slug={slug}
            section={data.uploadedPhotos}
            isManager={isManager}
            activeVersion={activeVersion}
          />
        ) : null}
      </main>

      <DeepDiveSectionEditor
        {...sectionProps("strategicSoWhat", "Strategic So What", getStrategicFields(data))}
      >
        <StrategicSoWhatSection
          title={data.strategicSoWhat.title}
          summary={data.strategicSoWhat.summary}
          takeaways={data.strategicSoWhat.takeaways}
          metadata={data.strategicSoWhat.metadata}
          lastUpdated={data.strategicSoWhat.lastUpdated}
        />
      </DeepDiveSectionEditor>

      <Footer variant="deep-dive" />
      <ScrollToTop variant="deep-dive" />
      <CitationPreviewPanel
        payload={citationPreview}
        onClose={() => setCitationPreview(null)}
      />
    </div>
  );
}
