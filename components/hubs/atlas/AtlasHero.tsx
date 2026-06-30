"use client";

import Image from "next/image";
import { useAtlasActive } from "./AtlasActiveContext";
import type { AtlasSidebarItem } from "./AtlasSidebar";

interface AtlasHeroProps {
  items: AtlasSidebarItem[];
}

export default function AtlasHero({ items }: AtlasHeroProps) {
  const { activeId } = useAtlasActive();
  const active = items.find((i) => i.id === activeId) ?? items[0];
  if (!active) return null;

  const categoriesCount = items.filter((i) => i.group === "categories").length;
  const eyebrow =
    active.group === "themes"
      ? "Strategic brief"
      : active.group === "coming-soon"
        ? "Pending categories"
        : `Category ${String(active.index ?? 0).padStart(2, "0")} of ${categoriesCount}`;

  return (
    <div
      key={active.id}
      data-atlas-hero
      className="relative w-full overflow-hidden animate-[atlasHeroFade_0.45s_ease-out]"
      style={{ height: "32vh", minHeight: 240 }}
    >
      {active.thumb ? (
        <Image
          src={active.thumb}
          alt=""
          fill
          unoptimized
          sizes="(min-width: 1024px) calc(100vw - 300px), 100vw"
          className="object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-primary/40" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/35 to-black/10" />
      <div className="relative h-full flex items-end max-w-7xl mx-auto px-8 md:px-12 pb-10">
        <div>
          <p className="text-[10px] tracking-[0.3em] uppercase text-cream/85 font-bold">
            {eyebrow}
          </p>
          <h2 className="font-display italic text-4xl md:text-5xl text-cream mt-2 leading-tight">
            {active.title}
          </h2>
          {active.subtitle && (
            <p className="mt-3 max-w-2xl text-cream/90 text-sm md:text-base">
              {active.subtitle}
            </p>
          )}
        </div>
      </div>
      <style jsx global>{`
        @keyframes atlasHeroFade {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  );
}
