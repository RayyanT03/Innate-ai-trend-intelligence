import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import NotificationBell from "./NotificationBell";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function stubFetch(payload: unknown, ok = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({ ok, json: () => Promise.resolve(payload) })
    )
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("NotificationBell", () => {
  it("links to the What's New feed", async () => {
    stubFetch({ tracked: true, unreadCount: 0, latestUpdateAtUtc: null });
    render(<NotificationBell />);
    expect(screen.getByTestId("hub-notification-bell")).toHaveAttribute(
      "href",
      "/notifications"
    );
  });

  it("shows the unread count when the user has new updates", async () => {
    stubFetch({
      tracked: true,
      unreadCount: 3,
      latestUpdateAtUtc: "2026-05-26T12:00:00.000Z",
    });
    render(<NotificationBell />);

    expect(await screen.findByText("3")).toBeVisible();
    expect(screen.getByTestId("hub-notification-bell")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("3 new updates")
    );
  });

  it("caps the badge at 9+", async () => {
    stubFetch({
      tracked: true,
      unreadCount: 25,
      latestUpdateAtUtc: "2026-05-26T12:00:00.000Z",
    });
    render(<NotificationBell />);
    expect(await screen.findByText("9+")).toBeVisible();
  });

  it("shows no badge when there are zero unread updates", async () => {
    stubFetch({ tracked: true, unreadCount: 0, latestUpdateAtUtc: null });
    render(<NotificationBell />);

    // Let the effect settle.
    await screen.findByTestId("hub-notification-bell");
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it("degrades silently to no badge on fetch error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("network")))
    );
    render(<NotificationBell />);

    await screen.findByTestId("hub-notification-bell");
    expect(screen.queryByText(/\d/)).toBeNull();
  });
});
