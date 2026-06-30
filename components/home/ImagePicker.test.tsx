import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import ImagePicker from "./ImagePicker";
import type { TrendImage } from "@/types/home";

vi.mock("@/components/shared/SafeImage", () => ({
  default: (props: { alt?: string; src?: string }) => (
    <img alt={props.alt} data-src={props.src} />
  ),
}));

function alt(url: string): TrendImage {
  return { imageUrl: url, originUrl: url, provider: "test" };
}

describe("ImagePicker", () => {
  it("always offers the current/primary image as a selectable option, even with no alternatives", () => {
    const onSelect = vi.fn();
    render(
      <ImagePicker
        currentUrl="https://cdn.example.com/primary.jpg"
        alternatives={[]}
        onSelect={onSelect}
      />
    );
    // Not a dead display anymore: the strip shows the current image labelled.
    expect(screen.getByText(/1 option\b/i)).toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();
    expect(
      screen.queryByText(/No alternative images available/i)
    ).not.toBeInTheDocument();
  });

  it("lists the primary first and de-dupes it from the alternatives", () => {
    const onSelect = vi.fn();
    render(
      <ImagePicker
        currentUrl="https://cdn.example.com/a.jpg"
        alternatives={[
          alt("https://cdn.example.com/a.jpg"), // same as current -> deduped
          alt("https://cdn.example.com/b.jpg"),
        ]}
        onSelect={onSelect}
      />
    );
    // current (a) + b = 2 unique options
    expect(screen.getByText(/2 options/i)).toBeInTheDocument();
  });

  it("re-selecting the primary thumbnail fires onSelect with the primary url", () => {
    const onSelect = vi.fn();
    render(
      <ImagePicker
        currentUrl="https://cdn.example.com/primary.jpg"
        alternatives={[alt("https://cdn.example.com/other.jpg")]}
        onSelect={onSelect}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /current image/i }));
    expect(onSelect).toHaveBeenCalledWith("https://cdn.example.com/primary.jpg");
  });
});
