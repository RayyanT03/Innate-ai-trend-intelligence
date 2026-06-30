import { describe, expect, it } from "vitest";

import {
  deriveSourceLabelFromUrl,
  extractSourceClaimAtoms,
  sourceLabelMatchesUrl,
  stripUnsupportedClaimAtoms,
} from "@/lib/source-quality-claim-support";

describe("source quality claim support helpers", () => {
  it("extracts exact numeric, currency, timeframe, and brand atoms", () => {
    const atoms = extractSourceClaimAtoms(
      "Body mists grew +107% to EUR265m, with Sol de Janeiro ranking #1 over a 12-18 month window."
    ).map((atom) => atom.value);

    expect(atoms).toContain("+107%");
    expect(atoms).toContain("EUR265m");
    expect(atoms).toContain("12-18 month");
    expect(atoms).toContain("Sol de Janeiro");
  });

  it("strips only sentences containing unsupported exact atoms", () => {
    const result = stripUnsupportedClaimAtoms(
      "Body mists are gaining mainstream relevance. European growth hit +107% according to the card.",
      ["+107%"]
    );

    expect(result).toBe("Body mists are gaining mainstream relevance.");
  });

  it("derives source labels from the actual linked domain", () => {
    expect(
      deriveSourceLabelFromUrl(
        "https://newsroom.pinterest.com/en-gb/post/pinterest-predicts-2026"
      )
    ).toBe("Pinterest Newsroom");
    expect(
      deriveSourceLabelFromUrl(
        "https://nielseniq.com/global/en/insights/report/2025/the-x-factor/"
      )
    ).toBe("NIQ");
  });

  it("preserves human source labels that plausibly match the linked domain", () => {
    expect(
      sourceLabelMatchesUrl(
        "Homes & Gardens",
        "https://www.homesandgardens.com/interior-design/color-trends"
      )
    ).toBe(true);
    expect(
      sourceLabelMatchesUrl(
        "Cosmetics Business",
        "https://newsroom.pinterest.com/en-gb/post/pinterest-predicts-2026"
      )
    ).toBe(false);
  });
});
