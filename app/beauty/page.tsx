import AtlasBeautyClient from "@/components/hubs/atlas/AtlasBeautyClient";
import BeautyHeader from "@/components/beauty/BeautyHeader";
import { HubSearchTriggerProvider } from "@/components/hubs/HubSearchTriggerContext";
import HubAccountBar from "@/components/hubs/HubAccountBar";
import Footer from "@/components/shared/Footer";
import ScrollToTop from "@/components/shared/ScrollToTop";
import { getBeautyHubSections } from "@/lib/hub-data";
import { getHubUserFromServerCookies } from "@/lib/hub-state/server-auth";
import { recordHubOpen } from "@/lib/hub-state/usage";

export const dynamic = "force-dynamic";

function getInitialSection(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function BeautyPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params: Record<string, string | string[] | undefined> = searchParams
    ? await searchParams
    : {};
  const user = await getHubUserFromServerCookies();
  const sections = await getBeautyHubSections({ userId: user?.id });
  const initialSection = getInitialSection(params.section);
  const currentPath = initialSection
    ? `/beauty?section=${encodeURIComponent(initialSection)}`
    : "/beauty";
  recordHubOpen({ userId: user?.id, hub: "beauty", path: currentPath });

  return (
    <div data-theme="beauty">
      <HubSearchTriggerProvider>
        <BeautyHeader />
        <HubAccountBar user={user} currentPath={currentPath} />
        <AtlasBeautyClient
          initialSections={sections}
          initialActiveId={initialSection}
          readOnly={!user}
          canUseGlobalControls={user?.role === "admin"}
          canManageCardPoolControls={Boolean(user)}
        />
        <Footer variant="beauty" />
        <ScrollToTop variant="beauty" />
      </HubSearchTriggerProvider>
    </div>
  );
}
