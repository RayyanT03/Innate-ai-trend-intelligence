import { deriveSourceLabelFromUrl } from "@/lib/image-sourcing";

export interface SanitizeSectionOptions {
  defaultSourceLabel: string;
}

function sanitizeProofSummary(
  value: unknown,
  fallbackSource: string
): Array<{ type: string; claim: string; source: string; timestamp: string }> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value
    .map((item) => {
      if (typeof item === "string") {
        return {
          type: "Editorial proof",
          claim: item,
          source: fallbackSource,
          timestamp: "2026",
        };
      }

      if (typeof item !== "object" || item === null) {
        return null;
      }

      const record = item as Record<string, unknown>;
      const claim =
        typeof record.claim === "string"
          ? record.claim
          : typeof record.details === "string"
            ? record.details
            : typeof record.summary === "string"
              ? record.summary
              : null;

      if (!claim) {
        return null;
      }

      return {
        type:
          typeof record.type === "string" ? record.type : "Editorial proof",
        claim,
        source:
          typeof record.source === "string" ? record.source : fallbackSource,
        timestamp:
          typeof record.timestamp === "string" ? record.timestamp : "2026",
      };
    })
    .filter(
      (
        item
      ): item is {
        type: string;
        claim: string;
        source: string;
        timestamp: string;
      } => item !== null
    );

  return items.length > 0 ? items : undefined;
}

function sanitizeRetailerLens(
  value: unknown
): Array<{ retailer: string; angle: string }> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value
    .map((item) => {
      if (typeof item !== "object" || item === null) {
        return null;
      }
      const record = item as Record<string, unknown>;
      if (
        typeof record.retailer === "string" &&
        typeof record.angle === "string"
      ) {
        return {
          retailer: record.retailer,
          angle: record.angle,
        };
      }
      return null;
    })
    .filter(
      (item): item is { retailer: string; angle: string } => item !== null
    );

  return items.length > 0 ? items : undefined;
}

function sanitizeTrend(
  rawTrend: unknown,
  index: number,
  options: SanitizeSectionOptions
): unknown {
  if (typeof rawTrend !== "object" || rawTrend === null) {
    return rawTrend;
  }

  const trend = { ...(rawTrend as Record<string, unknown>) };
  if (Array.isArray(trend.source)) {
    const sourceValues = trend.source
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (typeof item === "object" && item !== null) {
          const record = item as Record<string, unknown>;
          return typeof record.source === "string"
            ? record.source
            : typeof record.name === "string"
              ? record.name
              : null;
        }
        return null;
      })
      .filter((item): item is string => Boolean(item));

    trend.source = sourceValues.join(", ");
  }

  if (typeof trend.source !== "string" || !trend.source.trim()) {
    trend.source = options.defaultSourceLabel;
  }

  if (typeof trend.source === "string" && trend.source.includes("http")) {
    const firstUrl = trend.source
      .split(",")
      .map((item) => item.trim())
      .find((item) => item.startsWith("http://") || item.startsWith("https://"));

    const derivedSource = firstUrl ? deriveSourceLabelFromUrl(firstUrl) : null;
    trend.source = derivedSource || options.defaultSourceLabel;
  }

  const fallbackSource =
    typeof trend.source === "string" ? trend.source : "Approved Source";

  if (Array.isArray(trend.alternativeImages)) {
    const fallbackOriginUrl =
      typeof trend.sourceUrl === "string" ? trend.sourceUrl : "";
    const sanitizedAlternativeImages = trend.alternativeImages
      .map((item) => {
        if (typeof item === "string") {
          return {
            imageUrl: item,
            originUrl: fallbackOriginUrl,
            provider: "model",
          };
        }
        if (typeof item !== "object" || item === null) {
          return null;
        }
        const record = item as Record<string, unknown>;
        if (typeof record.imageUrl !== "string") {
          return null;
        }
        return {
          imageUrl: record.imageUrl,
          originUrl:
            typeof record.originUrl === "string"
              ? record.originUrl
              : fallbackOriginUrl,
          provider:
            typeof record.provider === "string" ? record.provider : "model",
        };
      })
      .filter(
        (
          item
        ): item is { imageUrl: string; originUrl: string; provider: string } =>
          item !== null
      );

    trend.alternativeImages =
      sanitizedAlternativeImages.length > 0 ? sanitizedAlternativeImages : undefined;
  }

  trend.retailerLens = sanitizeRetailerLens(trend.retailerLens);
  trend.proofSummary = sanitizeProofSummary(trend.proofSummary, fallbackSource);

  if (typeof trend.rankWithinCategory === "string") {
    const parsed = parseInt(trend.rankWithinCategory, 10);
    trend.rankWithinCategory = Number.isFinite(parsed) ? parsed : index + 1;
  } else if (typeof trend.rankWithinCategory !== "number") {
    trend.rankWithinCategory = index + 1;
  }

  if (typeof trend.confidence === "string") {
    const normalizedConfidence = trend.confidence.trim().toLowerCase();
    if (normalizedConfidence === "high") {
      trend.confidence = "High";
    } else if (normalizedConfidence === "medium") {
      trend.confidence = "Medium";
    } else if (normalizedConfidence === "low") {
      trend.confidence = "Low";
    } else {
      delete trend.confidence;
    }
  }

  return trend;
}

export function sanitizeSectionData(
  rawSection: unknown,
  options: SanitizeSectionOptions
): unknown {
  if (typeof rawSection !== "object" || rawSection === null) {
    return rawSection;
  }

  const section = { ...(rawSection as Record<string, unknown>) };
  if (Array.isArray(section.trends)) {
    section.trends = section.trends.map((trend, index) =>
      sanitizeTrend(trend, index, options)
    );
  }

  return section;
}
