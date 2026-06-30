import { describe, it, expect } from "vitest";
import {
  classifySourceUrl,
  sourceUrlWarning,
} from "@/lib/source-url-validation";

describe("source URL validation", () => {
  it("accepts real http(s) source links", () => {
    expect(classifySourceUrl("https://www.vogue.com/article/abc")).toBe("ok");
    expect(classifySourceUrl("http://reuters.com/x")).toBe("ok");
    expect(sourceUrlWarning("https://www.vogue.com/article/abc")).toBeNull();
  });

  it("does not flag an empty field (sources are optional)", () => {
    expect(classifySourceUrl("")).toBe("empty");
    expect(classifySourceUrl("   ")).toBe("empty");
    expect(classifySourceUrl(undefined)).toBe("empty");
    expect(sourceUrlWarning("")).toBeNull();
  });

  it("flags malformed / non-http values", () => {
    expect(classifySourceUrl("vogue.com/article")).toBe("not-a-url");
    expect(classifySourceUrl("just some text")).toBe("not-a-url");
    expect(classifySourceUrl("ftp://files.example/x")).toBe("not-a-url");
    expect(sourceUrlWarning("vogue.com/article")).toMatch(/full URL/i);
  });

  it("flags placeholder / fabricated example URLs", () => {
    for (const url of [
      "https://example.com/source",
      "https://www.example.org/x",
      "https://placeholder.co/600x400",
      "https://via.placeholder.com/150",
      "http://localhost:3000/fake",
      "https://yourdomain.com/article",
    ]) {
      expect(classifySourceUrl(url), url).toBe("placeholder");
      expect(sourceUrlWarning(url), url).toMatch(/placeholder|example/i);
    }
  });
});
