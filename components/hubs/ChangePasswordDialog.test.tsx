import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ChangePasswordDialog from "./ChangePasswordDialog";

afterEach(() => {
  vi.restoreAllMocks();
});

function fill(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("ChangePasswordDialog", () => {
  it("validates the confirmation match before calling the API", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");
    render(<ChangePasswordDialog onClose={() => {}} />);

    fill(/current password/i, "old-password");
    fill(/^new password/i, "a-fresh-password");
    fill(/confirm new password/i, "different-password");
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));

    expect(await screen.findByText(/do not match/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("submits to the API and shows success", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );
    render(<ChangePasswordDialog onClose={() => {}} />);

    fill(/current password/i, "old-password");
    fill(/^new password/i, "a-fresh-password");
    fill(/confirm new password/i, "a-fresh-password");
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/change-password",
      expect.objectContaining({ method: "POST" })
    ));
    expect(await screen.findByText(/password has been updated/i)).toBeInTheDocument();
  });

  it("surfaces a server error (e.g. wrong current password)", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "current password is incorrect" }), {
        status: 403,
      })
    );
    render(<ChangePasswordDialog onClose={() => {}} />);

    fill(/current password/i, "wrong");
    fill(/^new password/i, "a-fresh-password");
    fill(/confirm new password/i, "a-fresh-password");
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));

    expect(await screen.findByText(/current password is incorrect/i)).toBeInTheDocument();
  });
});
