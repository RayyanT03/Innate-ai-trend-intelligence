"use client";

import Image from "next/image";
import MaterialIcon from "@/components/shared/MaterialIcon";
import NotificationBell from "@/components/hubs/NotificationBell";
import { useHubSearchTrigger } from "@/components/hubs/HubSearchTriggerContext";
import { useAtlasActive } from "./AtlasActiveContext";
import AtlasExportMenu from "./AtlasExportMenu";

export interface AtlasSidebarItem {
  id: string;
  title: string;
  subtitle?: string;
  thumb: string;
  count: number;
  group: "themes" | "categories" | "coming-soon";
  index?: number;
}

interface AtlasSidebarProps {
  hubLabel: string;
  items: AtlasSidebarItem[];
  hub: "home" | "beauty";
}

export default function AtlasSidebar({ hubLabel, items, hub }: AtlasSidebarProps) {
  const themes = items.filter((i) => i.group === "themes");
  const categories = items.filter((i) => i.group === "categories");
  const comingSoon = items.filter((i) => i.group === "coming-soon");
  const totalTrends = items.reduce(
    (sum, i) => (i.group === "coming-soon" ? sum : sum + i.count),
    0
  );
  const search = useHubSearchTrigger();

  return (
    <aside
      data-atlas-sidebar
      className="border-r border-primary/10 bg-white/40 lg:sticky lg:top-0 lg:self-start lg:max-h-screen lg:overflow-y-auto"
    >
      <div className="px-5 py-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.3em] uppercase text-primary/40 font-bold">
              Dashboard
            </p>
            <h1 className="font-display italic text-2xl text-primary mt-1">
              {hubLabel}
            </h1>
            <p className="text-[10px] uppercase tracking-[0.22em] text-primary/40 mt-1">
              {categories.length + themes.length} sections · {totalTrends} trends
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <NotificationBell />
            <AtlasExportMenu hub={hub} />
          </div>
        </div>
        {search && (
          <button
            type="button"
            onClick={search.open}
            aria-label="Open trend search"
            data-testid="hub-search-trigger"
            className="mt-4 w-full flex items-center gap-2 px-3 py-2 rounded-md border border-primary/15 hover:border-primary/40 hover:bg-primary/5 text-[10px] uppercase tracking-[0.22em] font-bold text-primary/60 hover:text-primary transition-colors"
          >
            <MaterialIcon name="search" className="text-base" />
            <span>Search</span>
          </button>
        )}
      </div>

      <SidebarGroup label="Intelligent Themes" items={themes} />
      <SidebarGroup label="Categories" items={categories} />
      {comingSoon.length > 0 && (
        <SidebarGroup label="Coming Soon" items={comingSoon} muted />
      )}

      <div className="px-5 pt-6 pb-8 mt-2 border-t border-primary/10 text-[9px] uppercase tracking-[0.3em] text-primary/40 leading-relaxed">
        Click any section · main panel switches
      </div>
    </aside>
  );
}

function SidebarGroup({
  label,
  items,
  muted = false,
}: {
  label: string;
  items: AtlasSidebarItem[];
  muted?: boolean;
}) {
  const { activeId, setActiveId } = useAtlasActive();
  if (items.length === 0) return null;
  return (
    <div className="px-3 pb-2">
      <p className="px-2 mt-4 mb-2 text-[9px] tracking-[0.3em] uppercase text-primary/40 font-bold">
        {label}
      </p>
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setActiveId(item.id)}
                aria-current={active ? "page" : undefined}
                data-atlas-section-button={item.id}
                className={`w-full flex items-center gap-3 px-2 py-2 rounded-md text-left transition-colors group ${
                  active ? "bg-primary/10" : "hover:bg-primary/5"
                } ${muted ? "opacity-70" : ""}`}
              >
                <span
                  className={`relative w-10 h-10 rounded overflow-hidden border flex-shrink-0 bg-primary/5 ${
                    active ? "border-primary/40" : "border-primary/10"
                  }`}
                >
                  {item.thumb && (
                    <Image
                      src={item.thumb}
                      alt=""
                      fill
                      unoptimized
                      sizes="40px"
                      className="object-cover"
                    />
                  )}
                </span>
                <span className="flex-1 min-w-0">
                  <span
                    className={`block font-display italic text-sm leading-tight clamp-2 ${
                      active
                        ? "text-primary"
                        : "text-primary/70 group-hover:text-primary"
                    }`}
                  >
                    {item.title}
                  </span>
                  <span className="block text-[9px] uppercase tracking-[0.2em] text-primary/40 mt-0.5">
                    {item.group === "coming-soon"
                      ? `${item.count} pending`
                      : `${item.count} trend${item.count === 1 ? "" : "s"}`}
                  </span>
                </span>
                {active && (
                  <span className="w-1 h-8 bg-clay rounded-full" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
