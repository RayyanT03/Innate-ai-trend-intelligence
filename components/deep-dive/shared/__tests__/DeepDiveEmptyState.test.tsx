import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import DeepDiveEmptyState from "../DeepDiveEmptyState";

// Mock child components
vi.mock("@/components/shared/MaterialIcon", () => ({
  default: (props: { name: string }) => <span>{props.name}</span>,
}));

vi.mock("../GenerationProgress", () => ({
  default: () => <div data-testid="generation-progress">Generating...</div>,
}));

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock window.location.reload
const reloadMock = vi.fn();
Object.defineProperty(window, "location", {
  writable: true,
  value: { ...window.location, reload: reloadMock },
});

const defaultProps = {
  trendName: "Biophilic Design",
  category: "interiors",
  slug: "biophilic-design",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DeepDiveEmptyState", () => {
  it("renders trend name in h1", () => {
    render(<DeepDiveEmptyState {...defaultProps} />);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Biophilic Design");
  });

  it('renders "Generate Deep Dive" button with test id', () => {
    render(<DeepDiveEmptyState {...defaultProps} />);

    const button = screen.getByTestId("generate-deep-dive");
    expect(button).toBeInTheDocument();
    expect(button).toHaveTextContent("Generate Deep Dive");
  });

  it("back link points to dashboard", () => {
    render(<DeepDiveEmptyState {...defaultProps} />);

    const backLink = screen.getByRole("link", {
      name: /back to dashboard/i,
    });
    expect(backLink).toHaveAttribute("href", "/home");
  });

  it("renders pending messaging when generation is already in progress", () => {
    render(
      <DeepDiveEmptyState
        {...defaultProps}
        status="pending"
        statusMessage="Deep Dive is Currently Being Generated. Please check back in a few minutes."
      />
    );

    expect(screen.getByText(/generated in the background/i)).toBeInTheDocument();
    expect(screen.queryByTestId("generate-deep-dive")).not.toBeInTheDocument();
    expect(screen.getByText("Refresh Status")).toBeInTheDocument();
  });

  it("click generate shows GenerationProgress", async () => {
    // Return a promise that never resolves so the component stays in generating state
    mockFetch.mockReturnValueOnce(new Promise(() => {}));

    render(<DeepDiveEmptyState {...defaultProps} />);

    fireEvent.click(screen.getByTestId("generate-deep-dive"));

    await waitFor(() => {
      expect(screen.getByTestId("generation-progress")).toBeInTheDocument();
    });

    // The generate button should no longer be visible
    expect(screen.queryByTestId("generate-deep-dive")).not.toBeInTheDocument();
  });

  it('error state renders with "Try Again" button', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "API error" }),
    });

    render(<DeepDiveEmptyState {...defaultProps} />);

    fireEvent.click(screen.getByTestId("generate-deep-dive"));

    await waitFor(() => {
      expect(screen.getByText("Generation failed")).toBeInTheDocument();
    });

    expect(screen.getByText("API error")).toBeInTheDocument();
    expect(screen.getByText("Try Again")).toBeInTheDocument();
  });

  it('"Try Again" button triggers another generation attempt', async () => {
    // First call: fail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "API error" }),
    });

    render(<DeepDiveEmptyState {...defaultProps} />);

    fireEvent.click(screen.getByTestId("generate-deep-dive"));

    await waitFor(() => {
      expect(screen.getByText("Try Again")).toBeInTheDocument();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Second call: also pending (keeps component in generating state)
    mockFetch.mockReturnValueOnce(new Promise(() => {}));

    fireEvent.click(screen.getByText("Try Again"));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
});
