import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HubUserManagement from "@/components/hubs/HubUserManagement";
import type { HubUserAdminSummary } from "@/lib/hub-state/auth";

describe("HubUserManagement", () => {
  it("separates client users from QA users and labels password reset clearly", () => {
    render(
      <HubUserManagement
        currentUserId="admin"
        initialUsers={[
          makeUser({
            id: "admin",
            email: "admin@innate.local",
            name: "Innate Admin",
            role: "admin",
          }),
          makeUser({
            id: "qa",
            email: "hub-e2e-member@example.com",
            name: "Hub E2E Member",
            role: "member",
          }),
        ]}
      />
    );

    const clientTable = screen.getByRole("heading", {
      name: "Client / Team Users",
    }).closest("section");
    const qaTable = screen.getByRole("heading", {
      name: "QA / Test Users",
    }).closest("section");

    expect(clientTable).not.toBeNull();
    expect(qaTable).not.toBeNull();
    expect(within(clientTable!).getByText("admin@innate.local")).toBeVisible();
    expect(within(clientTable!).queryByText("hub-e2e-member@example.com"))
      .toBeNull();
    expect(within(qaTable!).getByText("hub-e2e-member@example.com")).toBeVisible();
    expect(within(qaTable!).queryByText("admin@innate.local")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Reset Password" })).toHaveLength(2);
    expect(screen.queryByText("Total Users")).toBeNull();
  });

  it("shows cumulative usage instead of only volatile active sessions", () => {
    render(
      <HubUserManagement
        currentUserId="admin"
        initialUsers={[
          makeUser({
            id: "admin",
            email: "admin@innate.local",
            name: "Innate Admin",
            role: "admin",
            activeSessionCount: 0,
            totalSessionCount: 6,
            hubOpenCount: 14,
            lastSeenAt: "2026-06-27T18:45:00.000Z",
          }),
        ]}
      />
    );

    expect(screen.getByText("Opens")).toBeVisible();
    expect(screen.getByText("Total sessions")).toBeVisible();
    expect(screen.queryByText("Sessions")).toBeNull();
    expect(screen.getByText("14")).toBeVisible();
    expect(screen.getByText("6")).toBeVisible();
    expect(screen.getByText("0 active")).toBeVisible();
  });

  it("keeps the add-user form collapsed until requested", () => {
    render(
      <HubUserManagement
        currentUserId="admin"
        initialUsers={[
          makeUser({
            id: "admin",
            email: "admin@innate.local",
            name: "Innate Admin",
            role: "admin",
          }),
        ]}
      />
    );

    expect(screen.queryByText("New Account")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add User" }));
    expect(screen.getByText("New Account")).toBeVisible();
    expect(screen.getByLabelText("Email")).toBeVisible();
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });
});

function makeUser(overrides: Partial<HubUserAdminSummary>): HubUserAdminSummary {
  return {
    id: "user",
    email: "user@innate.local",
    name: "User",
    role: "member",
    branchSource: "main",
    disabled: false,
    createdAt: "2026-05-26T00:00:00.000Z",
    updatedAt: "2026-05-26T00:00:00.000Z",
    activeSessionCount: 0,
    totalSessionCount: 0,
    overlayCount: 0,
    hubOpenCount: 0,
    lastSeenAt: undefined,
    ...overrides,
  };
}
