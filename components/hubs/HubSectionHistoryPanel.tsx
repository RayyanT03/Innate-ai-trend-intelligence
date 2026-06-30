"use client";

import { useEffect, useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type { VersionInfo } from "@/lib/data";

interface HubSectionHistoryPanelProps {
  sectionId: string;
  isOpen: boolean;
  onVersionSwitch: (version: string) => void;
  apiBasePath: "/api/home" | "/api/beauty" | "/api/beauty-skin-body";
}

export default function HubSectionHistoryPanel({
  sectionId,
  isOpen,
  onVersionSwitch,
  apiBasePath,
}: HubSectionHistoryPanelProps) {
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [active, setActive] = useState<string>("seed");
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (isOpen) {
      void loadVersions();
    }
  }, [apiBasePath, isOpen, sectionId]);

  async function loadVersions() {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await fetch(
        `${apiBasePath}/section-versions?sectionId=${sectionId}`
      );
      if (response.ok) {
        const data = await response.json();
        setVersions(data.versions || []);
        setActive(data.active || "seed");
      } else {
        setLoadError(true);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitch(version: string) {
    setSwitching(version);
    try {
      onVersionSwitch(version);
    } finally {
      setSwitching(null);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="overflow-hidden mb-8">
      <div className="border border-gray-100 bg-white p-4">
        <div className="flex items-center gap-2 mb-4">
          <MaterialIcon name="history" className="text-lg text-primary/60" />
          <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
            Version History
          </span>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-4">
            <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="text-xs text-gray-400">Loading versions...</span>
          </div>
        ) : loadError ? (
          <p className="text-xs text-red-500 py-4">
            Failed to load version history. Please try again.
          </p>
        ) : versions.length === 0 ? (
          <p className="text-xs text-gray-400 py-4">
            No previous versions. Regenerate this section to create version
            history.
          </p>
        ) : (
          <div className="space-y-2">
            <button
              onClick={() => handleSwitch("seed")}
              disabled={switching !== null}
              className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors ${
                active === "seed"
                  ? "bg-primary/5 border border-primary/10"
                  : "hover:bg-gray-50 border border-transparent"
              } disabled:opacity-50`}
            >
              <div className="flex items-center gap-2">
                <MaterialIcon
                  name={
                    active === "seed"
                      ? "radio_button_checked"
                      : "radio_button_unchecked"
                  }
                  className={`text-sm ${
                    active === "seed" ? "text-primary" : "text-gray-300"
                  }`}
                />
                <span className="text-xs font-bold uppercase tracking-widest text-gray-500">
                  Original (Seed)
                </span>
              </div>
            </button>

            {versions.map((v) => (
              <button
                key={v.version}
                onClick={() => handleSwitch(v.version)}
                disabled={switching !== null}
                className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors ${
                  active === v.version
                    ? "bg-primary/5 border border-primary/10"
                    : "hover:bg-gray-50 border border-transparent"
                } disabled:opacity-50`}
              >
                <div className="flex items-center gap-2">
                  <MaterialIcon
                    name={
                      active === v.version
                        ? "radio_button_checked"
                        : "radio_button_unchecked"
                    }
                    className={`text-sm ${
                      active === v.version ? "text-primary" : "text-gray-300"
                    }`}
                  />
                  <span className="text-xs font-bold uppercase tracking-widest text-gray-500">
                    {v.version.toUpperCase()}
                  </span>
                  <span className="text-[9px] text-gray-400">
                    {new Date(v.generatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[9px] text-gray-300 uppercase tracking-widest">
                    {v.model}
                  </span>
                  {switching === v.version && (
                    <MaterialIcon
                      name="sync"
                      className="text-sm text-primary animate-spin"
                    />
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
