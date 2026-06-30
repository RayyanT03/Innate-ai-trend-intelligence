import { describe, expect, it } from "vitest";

import { resolveRequestOrigin } from "@/lib/request-origin";

describe("resolveRequestOrigin", () => {
  it("prefers forwarded proto and host for proxied deployments", () => {
    const request = new Request("http://127.0.0.1:8082/api/home/card-action", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "client.example.com",
      },
    });

    expect(resolveRequestOrigin(request)).toBe("https://client.example.com");
  });

  it("falls back to the request url origin when no forwarded headers exist", () => {
    const request = new Request("https://preview.example.com/api/beauty/card-action");

    expect(resolveRequestOrigin(request)).toBe("https://preview.example.com");
  });
});
