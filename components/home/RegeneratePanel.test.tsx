import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import RegeneratePanel from "./RegeneratePanel";

describe("RegeneratePanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads prompt/config and submits selected custom source groups", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          prompt: "Prompt from API",
          sectionConfig: {
            promptOverride: "Prompt from API",
            sourceGroups: [],
            sourceGroupsMode: "all",
          },
          sourceGroupOptions: [
            { key: "editorial", label: "Editorial", count: 10 },
            { key: "trade-shows", label: "Trade Shows", count: 4 },
          ],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    const onGenerate = vi.fn();
    render(
      <RegeneratePanel
        sectionId="sustained"
        sectionDescription="Sustained Trends"
        onGenerate={onGenerate}
        onCancel={() => {}}
      />
    );

    await waitFor(() =>
      expect(screen.getByDisplayValue("Prompt from API")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByLabelText("Custom source groups"));
    fireEvent.click(screen.getByLabelText("Trade Shows (4)"));
    fireEvent.click(screen.getByRole("button", { name: /Generate/i }));

    expect(onGenerate).toHaveBeenCalledWith({
      promptOverride: "Prompt from API",
      sourceGroups: ["trade-shows"],
    });
  });
});
