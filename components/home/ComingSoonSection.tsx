"use client";

import MaterialIcon from "@/components/shared/MaterialIcon";
import {
  HOME_AGENT_SDK_CATEGORIES,
  type HomeAgentSdkCategoryConfig,
} from "@/lib/home-agent-sdk-categories";

export interface ComingSoonCategoryConfig {
  id: string;
  categoryCode: string;
  sectionTitle: string;
  sectionSubtitle: string;
}

function ComingSoonCard({ category }: { category: ComingSoonCategoryConfig }) {
  return (
    <div className="border border-dashed border-primary/20 bg-primary/[0.02] p-8 flex flex-col items-center justify-center text-center min-h-[220px] group hover:border-primary/30 hover:bg-primary/[0.04] transition-all">
      <div className="w-10 h-10 rounded-full bg-primary/8 flex items-center justify-center mb-4">
        <MaterialIcon
          name="hourglass_top"
          className="text-lg text-primary/40"
        />
      </div>
      <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-primary/30 mb-1">
        Coming Soon
      </p>
      <p className="text-xs text-primary/50 max-w-[200px] leading-relaxed">
        Agent SDK pipeline in progress
      </p>
    </div>
  );
}

export default function ComingSoonSection() {
  return <ComingSoonSectionInner missingSectionIds={HOME_AGENT_SDK_CATEGORIES.map((category) => category.id)} categories={HOME_AGENT_SDK_CATEGORIES} />;
}

export function ComingSoonSectionInner({
  missingSectionIds,
  categories: allCategories,
}: {
  missingSectionIds: string[];
  categories?: ComingSoonCategoryConfig[];
}) {
  const pool = allCategories ?? HOME_AGENT_SDK_CATEGORIES;
  const categories = pool.filter((category) =>
    missingSectionIds.includes(category.id)
  );

  if (categories.length === 0) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto px-6 space-y-20 mt-24">
      <div className="border-t border-primary/10 pt-8">
        <h2 className="font-display text-sm uppercase tracking-[0.25em] text-primary/40 mb-1">
          New Intelligence Categories
        </h2>
        <p className="text-xs text-primary/30">
          Expanded trend coverage powered by Claude Agent SDK — rolling out per
          category
        </p>
      </div>

      {categories.map((category) => (
        <section key={category.id} id={category.id}>
          <div className="flex items-baseline gap-3 mb-2">
            <h3 className="font-display text-2xl tracking-tight text-primary">
              {category.sectionTitle}
            </h3>
            <span className="text-[9px] font-bold tracking-widest text-primary/25 uppercase">
              {category.categoryCode}
            </span>
          </div>
          <p className="text-sm text-primary/50 mb-8">{category.sectionSubtitle}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-12">
            <ComingSoonCard category={category} />
          </div>
        </section>
      ))}
    </div>
  );
}
