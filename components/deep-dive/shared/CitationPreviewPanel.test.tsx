import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CitationPreviewPanel from "./CitationPreviewPanel";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, ...rest } = props;
    return <img {...rest} />;
  },
}));

describe("CitationPreviewPanel", () => {
  it("renders citation sources and closes on overlay click", () => {
    const onClose = vi.fn();
    render(
      <CitationPreviewPanel
        payload={{
          title: "Signal",
          subtitle: "Design",
          sources: [
            {
              url: "https://www.vogue.com/beauty",
              title: "Vogue citation",
              domain: "vogue.com",
              dateLabel: "Published Jun 2025",
            },
          ],
        }}
        onClose={onClose}
      />
    );

    expect(screen.getByRole("dialog", { name: "Citation Preview" })).toBeInTheDocument();
    expect(screen.getByText("Vogue citation")).toBeInTheDocument();
    expect(screen.getByText("Published Jun 2025")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("citation-preview-overlay"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape key", () => {
    const onClose = vi.fn();
    render(
      <CitationPreviewPanel
        payload={{ title: "Signal", sources: [] }}
        onClose={onClose}
      />
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
