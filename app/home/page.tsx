import AtlasHomeClient from "@/components/hubs/atlas/AtlasHomeClient";
import HomeHeader from "@/components/home/HomeHeader";
import { HubSearchTriggerProvider } from "@/components/hubs/HubSearchTriggerContext";
import HubAccountBar from "@/components/hubs/HubAccountBar";
import Footer from "@/components/shared/Footer";
import ScrollToTop from "@/components/shared/ScrollToTop";
import { getHomeHubSections } from "@/lib/hub-data";
import { getHubUserFromServerCookies } from "@/lib/hub-state/server-auth";
import { recordHubOpen } from "@/lib/hub-state/usage";

export const dynamic = "force-dynamic";

function getInitialSection(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HomeHubPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params: Record<string, string | string[] | undefined> = searchParams
    ? await searchParams
    : {};
  const user = await getHubUserFromServerCookies();
  const sections = await getHomeHubSections({ userId: user?.id });
  const initialSection = getInitialSection(params.section);
  const currentPath = initialSection
    ? `/home?section=${encodeURIComponent(initialSection)}`
    : "/home";
  recordHubOpen({ userId: user?.id, hub: "home", path: currentPath });

  return (
    <HubSearchTriggerProvider>
      <HomeHeader />
      <HubAccountBar user={user} currentPath={currentPath} />
      <AtlasHomeClient
        initialSections={sections}
        initialActiveId={initialSection}
        readOnly={!user}
        canUseGlobalControls={user?.role === "admin"}
        canManageCardPoolControls={Boolean(user)}
      />
      <Footer variant="home" />
      <ScrollToTop variant="home" />
    </HubSearchTriggerProvider>
  );
}
