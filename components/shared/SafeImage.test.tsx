import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SafeImage from "./SafeImage";

vi.mock("next/image", () => ({
  default: ({
    unoptimized,
    fallbackSources: _fallbackSources,
    ...props
  }: Record<string, unknown>) => (
    <img {...props} data-unoptimized={String(Boolean(unoptimized))} />
  ),
}));

describe("SafeImage", () => {
  it("uses the first fallback source when the primary source is empty", () => {
    render(
      <SafeImage
        src=""
        fallbackSources={["/images/defaults/innate-home-fallback-01.svg"]}
        alt="Fallback image"
        width={100}
        height={100}
      />
    );

    expect(screen.getByAltText("Fallback image")).toHaveAttribute(
      "src",
      "/images/defaults/innate-home-fallback-01.svg"
    );
  });

  it("cycles to fallback sources when the primary image fails", async () => {
    render(
      <SafeImage
        src="https://example.com/broken.jpg"
        fallbackSources={["/images/defaults/innate-home-fallback-02.svg"]}
        alt="Fallback image"
        width={100}
        height={100}
      />
    );

    fireEvent.error(screen.getByAltText("Fallback image"));

    await waitFor(() => {
      expect(screen.getByAltText("Fallback image")).toHaveAttribute(
        "src",
        "/images/defaults/innate-home-fallback-02.svg"
      );
    });
  });

  it("bypasses the Next image optimizer for local upload URLs", () => {
    render(
      <SafeImage
        src="/uploads/trend-images/user-1/beauty/sustained-themes/card/photo.png"
        alt="Uploaded image"
        width={100}
        height={100}
      />
    );

    expect(screen.getByAltText("Uploaded image")).toHaveAttribute(
      "data-unoptimized",
      "true"
    );
  });
});
