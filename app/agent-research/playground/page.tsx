import { AgentResearchPlaygroundClient } from "./_components/playground-client";
import { getAgentResearchPlaygroundInitialData } from "../_lib/agent-research-playground-data";

export default async function AgentResearchPlaygroundPage() {
  const data = await getAgentResearchPlaygroundInitialData();

  return (
    <AgentResearchPlaygroundClient
      initialGeneration={data.defaults.generation}
      initialHydration={data.defaults.hydration}
      initialJobs={data.recentJobs}
    />
  );
}
