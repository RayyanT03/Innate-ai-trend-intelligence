import { describe, expect, it } from "vitest";

import { decodeHtmlEntities } from "@/lib/html-entities";

describe("decodeHtmlEntities", () => {
  it("decodes the notifications-feed example (hex spaces, amp, hex colon)", () => {
    expect(
      decodeHtmlEntities(
        "Top&#x20;Interior&#x20;&amp;&#x20;Lifestyle&#x20;Design&#x20;Trends&#x20;to&#x20;Watch&#x20;in&#x20;2026"
      )
    ).toBe("Top Interior & Lifestyle Design Trends to Watch in 2026");

    expect(
      decodeHtmlEntities(
        "Retail&#x20;Trend&#x20;Forecasting&#x3a;&#x20;Buying&#x20;Strategy&#x20;Tips&#x20;for&#x20;2026"
      )
    ).toBe("Retail Trend Forecasting: Buying Strategy Tips for 2026");
  });

  it("decodes decimal and named entities", () => {
    expect(decodeHtmlEntities("A&#32;B&#38;C")).toBe("A B&C");
    expect(decodeHtmlEntities("tea&nbsp;&amp;&nbsp;biscuits")).toBe("tea & biscuits");
    expect(decodeHtmlEntities("they&rsquo;re here")).toBe("they’re here");
  });

  it("leaves unknown entities and plain text untouched", () => {
    expect(decodeHtmlEntities("normal title 2026")).toBe("normal title 2026");
    expect(decodeHtmlEntities("keep &widget; intact")).toBe("keep &widget; intact");
  });

  it("handles empty/nullish input", () => {
    expect(decodeHtmlEntities("")).toBe("");
    expect(decodeHtmlEntities(null)).toBe("");
    expect(decodeHtmlEntities(undefined)).toBe("");
  });

  it("ignores out-of-range numeric references rather than throwing", () => {
    expect(decodeHtmlEntities("bad &#x0; and &#1114112; refs")).toBe(
      "bad &#x0; and &#1114112; refs"
    );
  });
});
