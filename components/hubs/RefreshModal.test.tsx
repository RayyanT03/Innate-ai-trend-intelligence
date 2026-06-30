import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RefreshModal from "./RefreshModal";

describe("RefreshModal", () => {
  it("shows incremental and full refresh modes by default", () => {
    render(<RefreshModal onConfirm={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByText("Incremental")).toBeInTheDocument();
    expect(screen.getByText("Full (all 6)")).toBeInTheDocument();
  });

  it("hides full refresh when only incremental mode is allowed", () => {
    render(
      <RefreshModal
        allowedModes={["incremental"]}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText("Incremental")).toBeInTheDocument();
    expect(screen.queryByText("Full (all 6)")).not.toBeInTheDocument();
  });

  it("confirms the selected full mode when full mode is allowed", () => {
    const onConfirm = vi.fn();
    render(<RefreshModal onConfirm={onConfirm} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByText("Full (all 6)"));
    fireEvent.click(screen.getByRole("button", { name: /begin refresh/i }));

    expect(onConfirm).toHaveBeenCalledWith("full");
  });

  it("confirms incremental mode for member-only refresh", () => {
    const onConfirm = vi.fn();
    render(
      <RefreshModal
        allowedModes={["incremental"]}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /begin refresh/i }));

    expect(onConfirm).toHaveBeenCalledWith("incremental");
  });

  it("does not show the source-group picker when no options are provided", () => {
    render(<RefreshModal onConfirm={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.queryByText("Source Profile")).not.toBeInTheDocument();
  });

  const SOURCE_OPTIONS = [
    { key: "magazines", label: "Magazines & Editorial", count: 8 },
    { key: "social", label: "Social Platforms", count: 3 },
  ];

  it("defaults to all approved sources (empty array) when the picker is shown", () => {
    const onConfirm = vi.fn();
    render(
      <RefreshModal
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        sourceGroupOptions={SOURCE_OPTIONS}
      />
    );

    expect(screen.getByText("Source Profile")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /begin refresh/i }));

    expect(onConfirm).toHaveBeenCalledWith("incremental", { sourceGroups: [] });
  });

  it("emits the checked groups when custom source groups are selected", () => {
    const onConfirm = vi.fn();
    render(
      <RefreshModal
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        sourceGroupOptions={SOURCE_OPTIONS}
      />
    );

    fireEvent.click(screen.getByLabelText("Custom source groups"));
    fireEvent.click(screen.getByLabelText(/Magazines & Editorial/));
    fireEvent.click(screen.getByRole("button", { name: /begin refresh/i }));

    expect(onConfirm).toHaveBeenCalledWith("incremental", {
      sourceGroups: ["magazines"],
    });
  });

  it("disables confirm when custom mode is chosen with no groups checked", () => {
    render(
      <RefreshModal
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        sourceGroupOptions={SOURCE_OPTIONS}
      />
    );

    fireEvent.click(screen.getByLabelText("Custom source groups"));

    expect(screen.getByRole("button", { name: /begin refresh/i })).toBeDisabled();
  });

  it("seeds the picker from the stored custom selection", () => {
    const onConfirm = vi.fn();
    render(
      <RefreshModal
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        sourceGroupOptions={SOURCE_OPTIONS}
        initialSourceGroups={["social"]}
        initialSourceGroupsMode="custom"
      />
    );

    expect(screen.getByLabelText(/Social Platforms/)).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: /begin refresh/i }));

    expect(onConfirm).toHaveBeenCalledWith("incremental", {
      sourceGroups: ["social"],
    });
  });
});
