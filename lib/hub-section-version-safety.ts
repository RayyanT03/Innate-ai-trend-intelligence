import { getSectionDataVersion, type VersionInfo } from "@/lib/data";
import {
  assessHubSectionDeepDiveLinkSafety,
  assessHubSectionDeepDiveLinkSafetySync,
  loadCurrentHubDeepDiveTargetIndex,
  type DeepDiveTargetSafetyCategory,
  type HubSectionDeepDiveLinkSafety,
} from "@/lib/deep-dive-target-safety";

export type HubSectionVersionActivationSafety =
  | { ok: true; safety?: HubSectionDeepDiveLinkSafety }
  | {
      ok: false;
      status: 404 | 409;
      error: string;
      unsafeTargets?: HubSectionDeepDiveLinkSafety["unsafeTargets"];
    };

export async function assessHubSectionVersionActivation(input: {
  sectionId: string;
  version: string;
  dashboardCategory: string;
  deepDiveCategory: DeepDiveTargetSafetyCategory;
}): Promise<HubSectionVersionActivationSafety> {
  if (input.version === "seed") {
    return { ok: true };
  }

  const cached = await getSectionDataVersion<unknown>(
    input.sectionId,
    input.version,
    input.dashboardCategory
  );
  if (!cached) {
    return {
      ok: false,
      status: 404,
      error: "Section version does not exist",
    };
  }

  const safety = await assessHubSectionDeepDiveLinkSafety({
    category: input.deepDiveCategory,
    data: cached.data,
  });
  if (!safety.safe) {
    return {
      ok: false,
      status: 409,
      error: "Section version contains inactive or unsafe deep-dive links",
      unsafeTargets: safety.unsafeTargets,
    };
  }

  return { ok: true, safety };
}

export async function filterSafeHubSectionVersions(input: {
  sectionId: string;
  dashboardCategory: string;
  deepDiveCategory: DeepDiveTargetSafetyCategory;
  versions: VersionInfo[];
}): Promise<VersionInfo[]> {
  const index = await loadCurrentHubDeepDiveTargetIndex();
  const safeVersions: VersionInfo[] = [];

  for (const version of input.versions) {
    const cached = await getSectionDataVersion<unknown>(
      input.sectionId,
      version.version,
      input.dashboardCategory
    );
    if (!cached) continue;
    const safety = assessHubSectionDeepDiveLinkSafetySync({
      category: input.deepDiveCategory,
      data: cached.data,
      index,
    });
    if (safety.safe) safeVersions.push(version);
  }

  return safeVersions;
}
