import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import SectionPromptEditorModal from "./SectionPromptEditorModal";

vi.mock("@/components/shared/MaterialIcon", () => ({
  default: (props: { name: string }) => <span>{props.name}</span>,
}));

const CONFIG = {
  prompt: "FULL PROMPT",
  promptParts: {
    masterPrompt: "MASTER PROMPT TEXT",
    masterPromptLabel: "Shared Master Prompt",
    editablePrompt: "SECTION PROMPT TEXT",
    editablePromptLabel: "Section Prompt",
    outputFormat: "OUTPUT CONTRACT TEXT",
    outputFormatLabel: "JSON Output Contract",
  },
  sectionConfig: { updatedAtUtc: "2026-06-01T00:00:00Z" },
};

function mockFetch(saveImpl?: () => Response) {
  return vi.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method === "POST") {
      return saveImpl
        ? saveImpl()
        : new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    return new Response(JSON.stringify(CONFIG), { status: 200 });
  });
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => vi.restoreAllMocks());

describe("SectionPromptEditorModal", () => {
  it("loads the section prompt, keeps master/output read-only, and saves an edit", async () => {
    mockFetch();
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <SectionPromptEditorModal
        sectionId="sustained-themes"
        sectionName="Sustained Themes"
        loadEndpoint="/api/home/section-config?sectionId=sustained-themes"
        saveEndpoint="/api/home/section-config"
        onClose={onClose}
        onSaved={onSaved}
      />
    );

    // Editable section prompt is loaded into the editable textarea.
    const editable = (await screen.findByDisplayValue(
      "SECTION PROMPT TEXT"
    )) as HTMLTextAreaElement;
    expect(editable).not.toHaveAttribute("readonly");

    // Master + output contract render as read-only references.
    const master = screen.getByDisplayValue(
      "MASTER PROMPT TEXT"
    ) as HTMLTextAreaElement;
    expect(master).toHaveAttribute("readonly");

    // Save is disabled until the prompt actually changes.
    const saveButton = screen.getByRole("button", { name: /save prompt/i });
    expect(saveButton).toBeDisabled();

    fireEvent.change(editable, { target: { value: "SECTION PROMPT EDITED" } });
    expect(saveButton).not.toBeDisabled();

    // Confirm step before persisting.
    fireEvent.click(saveButton);
    fireEvent.click(screen.getByRole("button", { name: /yes, save prompt/i }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith("SECTION PROMPT EDITED");
      expect(onClose).toHaveBeenCalled();
    });

    const postCall = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "POST"
    );
    expect(postCall?.[0]).toBe("/api/home/section-config");
    expect(JSON.parse((postCall?.[1] as RequestInit).body as string)).toEqual({
      sectionId: "sustained-themes",
      promptOverride: "SECTION PROMPT EDITED",
    });
  });

  it("surfaces a save error without closing the modal", async () => {
    mockFetch(() =>
      new Response(JSON.stringify({ error: "Not authorised" }), { status: 403 })
    );
    const onClose = vi.fn();

    render(
      <SectionPromptEditorModal
        sectionId="sustained-themes"
        sectionName="Sustained Themes"
        loadEndpoint="/load"
        saveEndpoint="/save"
        onClose={onClose}
      />
    );

    const editable = (await screen.findByDisplayValue(
      "SECTION PROMPT TEXT"
    )) as HTMLTextAreaElement;
    fireEvent.change(editable, { target: { value: "EDITED" } });
    fireEvent.click(screen.getByRole("button", { name: /save prompt/i }));
    fireEvent.click(screen.getByRole("button", { name: /yes, save prompt/i }));

    await waitFor(() => {
      expect(screen.getByText("Not authorised")).toBeInTheDocument();
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
