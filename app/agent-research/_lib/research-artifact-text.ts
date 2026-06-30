import { readFile } from "node:fs/promises";

type TextBlock = {
  type?: string;
  text?: string;
};

type ArtifactShape = {
  extractedJson?: string;
  text?: string;
  turns?: Array<{
    text?: string;
  }>;
  results?: Array<{
    outputText?: string;
    raw?: {
      outputText?: string;
    };
    result?: {
      message?: {
        content?: TextBlock[];
      };
    };
  }>;
};

export async function readResearchArtifact(path: string) {
  return JSON.parse(await readFile(path, "utf8")) as ArtifactShape;
}

function extractJsonFence(text: string) {
  const fence = text.match(/```json\s*([\s\S]*?)\s*```/i);
  if (fence?.[1]) {
    return fence[1].trim();
  }

  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1).trim();
  }

  return text.trim();
}

export function artifactJsonText(artifact: ArtifactShape) {
  if (artifact.extractedJson) {
    return extractJsonFence(artifact.extractedJson);
  }

  if (artifact.text) {
    return extractJsonFence(artifact.text);
  }

  const agentText = artifact.results?.[0]?.outputText ?? artifact.results?.[0]?.raw?.outputText;
  if (agentText) {
    return extractJsonFence(agentText);
  }

  const batchText = (artifact.results?.[0]?.result?.message?.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");

  if (batchText) {
    return extractJsonFence(batchText);
  }

  const turnText = (artifact.turns ?? [])
    .map((turn) => turn.text ?? "")
    .filter(Boolean)
    .join("\n");

  return extractJsonFence(turnText);
}
