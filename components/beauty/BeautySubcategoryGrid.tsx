"use client";

import type { HomeTrendSection } from "@/types/home";
import HubTrendCard from "@/components/hubs/HubTrendCard";

interface BeautySubcategoryGridProps {
  section: HomeTrendSection;
}

export default function BeautySubcategoryGrid({
  section,
}: BeautySubcategoryGridProps) {
  return (
    <div>
      <h3 className="font-display text-lg text-primary/80 mb-4">
        {section.title}
      </h3>
      {section.subtitle && (
        <p className="text-[11px] text-gray-400 uppercase tracking-widest mb-6">
          {section.subtitle}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {section.trends.map((trend) => (
          <HubTrendCard
            key={trend.slug}
            trend={trend}
            variant={section.variant}
            deepDiveCategory="beauty"
          />
        ))}
      </div>
    </div>
  );
}
