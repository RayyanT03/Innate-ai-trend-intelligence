import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import UploadedPhotosSection from "./UploadedPhotosSection";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/shared/SafeImage", () => ({
  default: (props: Record<string, unknown>) => (
    <img alt={props.alt as string} src={props.src as string} />
  ),
}));

describe("UploadedPhotosSection", () => {
  it("explains that manager-uploaded deep-dive photos are shared", () => {
    render(
      <UploadedPhotosSection
        category="home"
        slug="test-trend"
        isManager
        section={{ timestamp: "Updated 9 Jun 2026", photos: [] }}
      />
    );

    expect(
      screen.getByText(
        /photos attached here are shared on this deep dive for other users and viewers/i
      )
    ).toBeInTheDocument();
  });

  it("does not clobber the gallery when a stale server refetch arrives for the same deep dive", () => {
    const photo = {
      id: "photo-1",
      imageUrl: "/uploads/photo.jpg",
      uploadedAt: "2026-06-09T00:00:00.000Z",
    };
    const { rerender } = render(
      <UploadedPhotosSection
        category="home"
        slug="test-trend"
        isManager={false}
        section={{ timestamp: "Updated 9 Jun 2026", photos: [photo] }}
        activeVersion="v1"
      />
    );

    expect(screen.getByRole("img")).toBeInTheDocument();

    // Simulates a stale RSC refetch landing after a mutation: same deep dive,
    // but the server payload momentarily lacks the photo. The gallery must keep
    // showing what the user sees, not flicker back to the stale set.
    rerender(
      <UploadedPhotosSection
        category="home"
        slug="test-trend"
        isManager={false}
        section={{ timestamp: "Updated 9 Jun 2026", photos: [] }}
        activeVersion="v1"
      />
    );

    expect(screen.getByRole("img")).toBeInTheDocument();
  });

  it("re-initialises the gallery when navigating to a different deep dive", () => {
    const photo = {
      id: "photo-1",
      imageUrl: "/uploads/photo.jpg",
      uploadedAt: "2026-06-09T00:00:00.000Z",
    };
    const { rerender } = render(
      <UploadedPhotosSection
        category="home"
        slug="trend-a"
        isManager={false}
        section={{ timestamp: "Updated 9 Jun 2026", photos: [photo] }}
        activeVersion="v1"
      />
    );

    expect(screen.getByRole("img")).toBeInTheDocument();

    rerender(
      <UploadedPhotosSection
        category="home"
        slug="trend-b"
        isManager={false}
        section={{ timestamp: "Updated 9 Jun 2026", photos: [] }}
        activeVersion="v2"
      />
    );

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("does not show manager upload scope copy to viewers", () => {
    render(
      <UploadedPhotosSection
        category="home"
        slug="test-trend"
        isManager={false}
        section={{
          timestamp: "Updated 9 Jun 2026",
          photos: [
            {
              id: "photo-1",
              imageUrl: "/uploads/photo.jpg",
              uploadedAt: "2026-06-09T00:00:00.000Z",
            },
          ],
        }}
      />
    );

    expect(
      screen.queryByText(
        /photos attached here are shared on this deep dive for other users and viewers/i
      )
    ).not.toBeInTheDocument();
  });
});
