"use client";

import HubPageClient from "@/components/hubs/HubPageClient";
import BeautyTrendSection from "./BeautyTrendSection";
import type { HomeData } from "@/types/home";

interface BeautySkinBodyClientProps {
  initialSections: HomeData;
  readOnly?: boolean;
}

export default function BeautySkinBodyClient({
  initialSections,
  readOnly = false,
}: BeautySkinBodyClientProps) {
  return (
    <HubPageClient
      initialSections={initialSections}
      apiBasePath="/api/beauty-skin-body"
      SectionComponent={BeautyTrendSection}
      readOnly={readOnly}
    />
  );
}
