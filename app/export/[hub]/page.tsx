import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ExportMagazine from "@/components/export/ExportMagazine";
import PrintTrigger from "@/components/export/PrintTrigger";
import {
  hubLabelFor,
  isExportHub,
  selectSectionsForExport,
} from "@/lib/export/hub-export-model";
import { getBeautyHubSections, getHomeHubSections } from "@/lib/hub-data";
import "./export-print.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Innate AI · Trend Intelligence Export",
};

type SearchParams = Record<string, string | string[] | undefined>;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Print-optimized hub export route (`/export/home`, `/export/beauty`).
 * Server-renders the magazine layout from current hub data; the client
 * `PrintTrigger` produces the PDF via the browser's native print pipeline —
 * no server-side headless browser, keeping the prod box safe.
 */
export default async function HubExportPage({
  params,
  searchParams,
}: {
  params: Promise<{ hub: string }>;
  searchParams?: Promise<SearchParams>;
}) {
  const { hub } = await params;
  if (!isExportHub(hub)) {
    notFound();
  }

  const query = searchParams ? await searchParams : {};
  const sectionId = firstParam(query.section);
  const autoPrint = firstParam(query.autoprint) === "1";

  const allSections =
    hub === "home"
      ? await getHomeHubSections()
      : await getBeautyHubSections();
  const sections = selectSectionsForExport(allSections, sectionId);

  if (sections.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#e7e2d8] p-8 text-center font-light text-neutral-600">
        <div>
          <h1 className="mb-2 font-serif text-2xl italic">
            {hubLabelFor(hub)} — nothing to export
          </h1>
          <p className="text-sm">
            This hub has no published trends yet. Generate content first, then
            try the export again.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <ExportMagazine hub={hub} sections={sections} />
      <PrintTrigger autoPrint={autoPrint} />
    </>
  );
}
