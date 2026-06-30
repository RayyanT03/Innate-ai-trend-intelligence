/**
 * Anthropic Provider — Claude Sonnet 4
 */
import Anthropic from "@anthropic-ai/sdk";
import type { LLMProvider, LLMRequest, LLMResponse } from "./base";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not configured");
    }
    client = new Anthropic({ apiKey });
  }
  return client;
}

export const anthropicProvider: LLMProvider = {
  name: "anthropic",

  async call(request: LLMRequest): Promise<LLMResponse> {
    const anthropic = getClient();

    // Build messages
    const messages: Anthropic.MessageParam[] = [
      { role: "user", content: request.userPrompt },
    ];

    // Base params
    const params: Anthropic.MessageCreateParams = {
      model: request.model,
      max_tokens: request.maxTokens,
      temperature: request.temperature,
      system: request.systemPrompt,
      messages,
    };

    if (request.outputFormat === "structured_outputs" && request.jsonSchema) {
      // Use Anthropic's tool_use with a single tool to enforce JSON schema
      // This is the recommended approach for structured outputs with Claude
      const response = await anthropic.messages.create({
        ...params,
        tools: [
          {
            name: "generate_output",
            description: "Generate the structured output matching the required schema",
            input_schema: request.jsonSchema as Anthropic.Tool.InputSchema,
          },
        ],
        tool_choice: { type: "tool", name: "generate_output" },
      });

      // Extract the tool use content
      const toolUseBlock = response.content.find(
        (block): block is Anthropic.ToolUseBlock =>
          block.type === "tool_use"
      );

      const content = toolUseBlock
        ? JSON.stringify(toolUseBlock.input)
        : "";

      return {
        content,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        finishReason: response.stop_reason ?? "unknown",
      };
    }

    // json_object mode — ask for JSON in the prompt
    const jsonSystemPrompt = request.systemPrompt + "\n\nIMPORTANT: Respond with valid JSON only. No markdown, no explanation.";
    const response = await anthropic.messages.create({
      ...params,
      system: jsonSystemPrompt,
    });

    const textBlock = response.content.find(
      (block): block is Anthropic.TextBlock =>
        block.type === "text"
    );

    return {
      content: textBlock?.text ?? "",
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      finishReason: response.stop_reason ?? "unknown",
    };
  },
};
