import {
  getDefaultGenerationInput,
  getDefaultHydrationInput,
} from "@/lib/agent-research/playground-runtime";
import {
  listPlaygroundJobs,
  readPlaygroundArtifactText,
  readPlaygroundJob,
} from "@/lib/agent-research/playground-store";

export async function getAgentResearchPlaygroundInitialData() {
  const recentJobs = await listPlaygroundJobs(20);
  const latestGeneration = recentJobs.find(
    (job) => job.kind === "generation" && job.finalJsonArtifactId
  );

  let latestGenerationJsonText = "[]";
  if (latestGeneration?.finalJsonArtifactId) {
    const artifact = await readPlaygroundArtifactText({
      jobId: latestGeneration.id,
      artifactId: latestGeneration.finalJsonArtifactId,
    });
    if (artifact?.content) {
      latestGenerationJsonText = artifact.content;
    }
  }

  return {
    defaults: {
      generation: getDefaultGenerationInput(),
      hydration: getDefaultHydrationInput(latestGenerationJsonText),
    },
    recentJobs,
  };
}

export async function getPlaygroundRunDetail(jobId: string) {
  const job = await readPlaygroundJob(jobId);
  if (!job) return null;

  const finalTextArtifact = job.finalTextArtifactId
    ? await readPlaygroundArtifactText({
        jobId: job.id,
        artifactId: job.finalTextArtifactId,
      })
    : null;
  const finalJsonArtifact = job.finalJsonArtifactId
    ? await readPlaygroundArtifactText({
        jobId: job.id,
        artifactId: job.finalJsonArtifactId,
      })
    : null;

  return {
    job,
    finalTextUrl: job.finalTextArtifactId
      ? `/agent-research/playground/runs/${job.id}/raw.txt`
      : null,
    finalJsonUrl: job.finalJsonArtifactId
      ? `/agent-research/playground/runs/${job.id}/output.json`
      : null,
    artifactLinks: job.artifacts.map((artifact) => ({
      ...artifact,
      href: `/agent-research/playground/runs/${job.id}/artifacts/${artifact.id}`,
    })),
    finalTextPreview: finalTextArtifact?.content ?? null,
    finalJsonPreview: finalJsonArtifact?.content ?? null,
  };
}
