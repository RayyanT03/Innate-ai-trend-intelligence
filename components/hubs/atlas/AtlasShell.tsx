"use client";

/**
 * Atlas shell — the live /home and /beauty layout: sticky sidebar (AtlasSidebar)
 * plus a main panel that shows exactly ONE section at a time (inactive sections
 * stay mounted but display:none). The active section syncs to the ?section=
 * query param and survives back/forward navigation with scroll restore.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AtlasActiveContext } from "./AtlasActiveContext";
import AtlasSidebar, { type AtlasSidebarItem } from "./AtlasSidebar";
import AtlasHero from "./AtlasHero";

interface AtlasShellProps {
  hubLabel: string;
  items: AtlasSidebarItem[];
  hub: "home" | "beauty";
  initialActiveId?: string;
  children: ReactNode;
}

/**
 * Owns the activeId state for the Atlas layout and provides the sidebar +
 * main panel layout grid. Children are rendered inside the main panel below
 * the hero band; each child is expected to be wrapped in AtlasSectionFrame
 * so that only the active one is visually shown.
 */
export default function AtlasShell({
  hubLabel,
  items,
  hub,
  initialActiveId,
  children,
}: AtlasShellProps) {
  const validIds = useMemo(() => new Set(items.map((item) => item.id)), [items]);
  const defaultId =
    initialActiveId && validIds.has(initialActiveId)
      ? initialActiveId
      : items[0]?.id ?? "";
  const [activeId, setActiveIdState] = useState(defaultId);
  const [isHydrated, setIsHydrated] = useState(false);
  const skipNextScrollRestoreRef = useRef(false);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const getActiveIdFromLocation = useCallback(() => {
    if (typeof window === "undefined") return defaultId;
    const section = new URL(window.location.href).searchParams.get("section");
    return section && validIds.has(section) ? section : defaultId;
  }, [defaultId, validIds]);

  const saveCurrentScrollPosition = useCallback(() => {
    if (typeof window === "undefined") return;
    const key = `atlas-scroll:${window.location.pathname}${window.location.search}`;
    window.sessionStorage.setItem(key, String(window.scrollY));
  }, []);

  const setActiveId = useCallback(
    (nextId: string) => {
      if (!validIds.has(nextId)) return;
      if (nextId === activeId) return;
      setActiveIdState(nextId);
      if (typeof window === "undefined") return;
      saveCurrentScrollPosition();
      const url = new URL(window.location.href);
      url.searchParams.set("section", nextId);
      window.history.pushState(null, "", `${url.pathname}${url.search}`);
      skipNextScrollRestoreRef.current = true;
      window.scrollTo(0, 0);
    },
    [activeId, saveCurrentScrollPosition, validIds]
  );

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncActiveIdToLocation = () => {
      setActiveIdState(getActiveIdFromLocation());
    };

    syncActiveIdToLocation();
    window.addEventListener("popstate", syncActiveIdToLocation);
    window.addEventListener("pageshow", syncActiveIdToLocation);
    return () => {
      window.removeEventListener("popstate", syncActiveIdToLocation);
      window.removeEventListener("pageshow", syncActiveIdToLocation);
    };
  }, [getActiveIdFromLocation]);

  useEffect(() => {
    const section = searchParams.get("section");
    const nextId = section && validIds.has(section) ? section : defaultId;
    setActiveIdState(nextId);
  }, [defaultId, searchParams, validIds]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previousRestoration;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (skipNextScrollRestoreRef.current) {
      skipNextScrollRestoreRef.current = false;
      return;
    }
    const query = searchParams.toString();
    const key = `atlas-scroll:${pathname}${query ? `?${query}` : ""}`;
    const saved = window.sessionStorage.getItem(key);
    if (!saved) return;
    const y = Number(saved);
    if (Number.isFinite(y) && y > 0) {
      window.requestAnimationFrame(() => window.scrollTo(0, y));
    }
  }, [activeId, pathname, searchParams]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let frame = 0;
    const saveScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        saveCurrentScrollPosition();
      });
    };
    window.addEventListener("scroll", saveScroll, { passive: true });
    window.addEventListener("pagehide", saveScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", saveScroll);
      window.removeEventListener("pagehide", saveScroll);
    };
  }, [saveCurrentScrollPosition]);

  return (
    <AtlasActiveContext.Provider value={{ activeId, setActiveId }}>
      <div
        data-atlas-hydrated={isHydrated ? "true" : "false"}
        className="grid grid-cols-1 lg:grid-cols-[300px_1fr] min-h-screen bg-cream"
      >
        <AtlasSidebar hubLabel={hubLabel} items={items} hub={hub} />
        <main className="bg-cream overflow-x-hidden">
          <AtlasHero items={items} />
          <div className="pt-8 pb-32">{children}</div>
        </main>
      </div>
    </AtlasActiveContext.Provider>
  );
}
