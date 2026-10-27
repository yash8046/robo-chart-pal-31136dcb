import { describe, expect, it } from "vitest";
import { reviewContent } from "@/lib/seo/contentQuality";
import { articleSchema, websiteSchema } from "@/lib/seo/schema";

describe("website editorial evidence triage", () => {
  it("flags untraced numbers but not labelled hypothetical arithmetic", () => {
    const flags = reviewContent([{ url: "/learn", sections: [
      { heading: "Example", body: "Account values change from 100 to 80.", hypothetical: true },
      { heading: "Data", body: "Return was 20%." },
      { heading: "Sourced data", body: "Return was 10%.", source: "provider report" },
    ] }]);
    expect(flags).toEqual([{ url: "/learn", section: 1, reason: "numerical-source-needs-review" }]);
  });
  it("requires observation time for marked market data", () => {
    expect(reviewContent([{ url: "/example", sections: [{ heading: "Quote", body: "Available quote", source: "provider", marketData: true }] }]))
      .toEqual([{ url: "/example", section: 0, reason: "missing-observation-time" }]);
  });
  it("flags repeated substantive passages and empty sections", () => {
    const body = "Markets contain stocks bonds funds currencies commodities and derivatives with different liquidity trading hours settlement conventions price sources currency units historical observation windows risk exposures and available information.";
    const flags = reviewContent([{ url: "/one", sections: [{ heading: "Context", body }] }, { url: "/two", sections: [{ heading: "Context", body }, { heading: "Empty", body: "" }] }]);
    expect(flags).toContainEqual({ url: "/two", section: 0, reason: "repeated-passage", relatedUrl: "/one" });
    expect(flags).toContainEqual({ url: "/two", section: 1, reason: "empty-section" });
  });
});

describe("evidence-based structured data", () => {
  it("does not manufacture publication or modification dates", () => {
    const schema = articleSchema({ headline: "Guide", description: "Education", url: "https://algoinsight.in/learn" });
    expect(schema).not.toHaveProperty("datePublished");
    expect(schema).not.toHaveProperty("dateModified");
  });
  it("preserves explicitly supplied dates", () => {
    expect(articleSchema({ headline: "Guide", description: "Education", url: "https://algoinsight.in/learn", datePublished: "2026-10-27" })).toHaveProperty("datePublished", "2026-10-27");
  });
  it("does not advertise an unavailable public search action", () => {
    expect(websiteSchema()).not.toHaveProperty("potentialAction");
  });
});