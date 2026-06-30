import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DeepDiveSectionEditor from "./DeepDiveSectionEditor";

describe("DeepDiveSectionEditor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("submits prompt override and selected source groups for regeneration", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          prompt: "Deep-dive prompt",
          sectionConfig: {
            sourceGroups: [],
            sourceGroupsMode: "all",
          },
          sourceGroupOptions: [
            { key: "retailers", label: "Retailers", count: 5 },
            { key: "social", label: "Social", count: 3 },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    const onRegenerate = vi.fn();
    render(
      <DeepDiveSectionEditor
        sectionKey="marketDynamics"
        sectionLabel="Market Dynamics"
        promptEndpoint="/api/deep-dive/generate-section?category=home&slug=test&sectionKey=marketDynamics"
        sectionData={{ metrics: [] }}
        isEditing={false}
        isRegenerating={false}
        onStartEdit={() => {}}
        onCancelEdit={() => {}}
        onSave={() => {}}
        onRegenerate={onRegenerate}
      >
        <div>Section Content</div>
      </DeepDiveSectionEditor>
    );

    fireEvent.click(screen.getByRole("button", { name: /Regenerate/i }));

    await waitFor(() =>
      expect(screen.getByDisplayValue("Deep-dive prompt")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByLabelText("Custom source groups"));
    fireEvent.click(screen.getByLabelText("Social (3)"));
    fireEvent.click(screen.getByRole("button", { name: /Generate/i }));

    expect(onRegenerate).toHaveBeenCalledWith({
      promptOverride: "Deep-dive prompt",
      sourceGroups: ["social"],
    });
  });
});
