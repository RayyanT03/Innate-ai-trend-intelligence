"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";

interface VersionInfo {
  version: string;
  generatedAt: string;
  model: string;
}

interface UseVersionManagementOptions {
  generateEndpoint?: string;
  generateBody?: Record<string, string>;
  trendName: string;
}

export default function useVersionManagement(
  category: string,
  slug: string,
  options: UseVersionManagementOptions
) {
  const {
    generateEndpoint = "/api/deep-dive/generate",
    generateBody,
    trendName,
  } = options;

  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [active, setActive] = useState("seed");
  const router = useRouter();

  const fetchVersions = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/deep-dive/versions?category=${category}&slug=${slug}`
      );
      if (res.ok) {
        const data = await res.json();
        setVersions(data.versions);
        setActive(data.active);
      }
    } catch {
      // Silently fail — versions list is non-critical
    }
  }, [category, slug]);

  useEffect(() => {
    fetchVersions();
  }, [fetchVersions]);

  const handleRegenerate = async (promptOverride?: string) => {
    setLoading(true);
    setError(null);

    try {
      const bodyData = generateBody ?? { category, slug, trendName };
      if (promptOverride) {
        (bodyData as Record<string, unknown>).promptOverride = promptOverride;
      }
      const res = await fetch(generateEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyData),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Generation failed");
      }

      const data = await res.json();
      if (res.status === 202 || data.status === "pending") {
        await fetchVersions();
        router.refresh();
        return;
      }

      if (data.version) {
        setActive(data.version);
      }
      await fetchVersions();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    setError(null);

    try {
      const res = await fetch("/api/deep-dive/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, slug }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Restore failed");
      }

      setActive("seed");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete version ${active}? This will restore to seed data.`)) return;
    setDeleting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/deep-dive/versions?category=${category}&slug=${slug}&version=${active}`,
        { method: "DELETE" }
      );

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Delete failed");
      }

      setActive("seed");
      await fetchVersions();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeleting(false);
    }
  };

  const handleVersionSwitch = async (version: string) => {
    if (version === active) return;
    setSwitching(true);
    setError(null);

    try {
      const res = await fetch("/api/deep-dive/versions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, slug, version }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Switch failed");
      }

      setActive(version);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSwitching(false);
    }
  };

  const busy = loading || restoring || switching || deleting;

  return {
    versions,
    active,
    loading,
    restoring,
    switching,
    deleting,
    busy,
    error,
    handleRegenerate,
    handleRestore,
    handleDelete,
    handleVersionSwitch,
  };
}
