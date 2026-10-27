/** Deterministic editorial triage, not a fact checker or authorship detector. */
export interface ReviewSection {
  heading: string;
  body: string;
  source?: string;
  hypothetical?: boolean;
  marketData?: boolean;
  observedAt?: string;
}
export interface ReviewPage { url: string; sections: ReviewSection[] }
export interface ContentFlag { url: string; section: number; reason: string; relatedUrl?: string }

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const words = (text: string) => new Set(normalize(text).split(" ").filter(Boolean));

export function reviewContent(pages: ReviewPage[]): ContentFlag[] {
  const flags: ContentFlag[] = [];
  const previous: { url: string; body: string; tokens: Set<string> }[] = [];
  for (const page of pages) {
    page.sections.forEach((section, index) => {
      const body = normalize(section.body);
      if (!section.heading.trim() || !body) flags.push({ url: page.url, section: index, reason: "empty-section" });
      if (/\d/.test(section.body) && !section.source && !section.hypothetical) {
        flags.push({ url: page.url, section: index, reason: "numerical-source-needs-review" });
      }
      if (section.marketData && !section.observedAt) flags.push({ url: page.url, section: index, reason: "missing-observation-time" });
      const tokens = words(body);
      // Short shared navigation/disclosure snippets are not content-duplication evidence.
      if (tokens.size >= 20) {
        for (const earlier of previous) {
          const union = new Set([...tokens, ...earlier.tokens]);
          const intersection = [...tokens].filter(token => earlier.tokens.has(token)).length;
          if (body === earlier.body || intersection / union.size >= 0.85) {
            flags.push({ url: page.url, section: index, reason: body === earlier.body ? "repeated-passage" : "similar-passage-needs-review", relatedUrl: earlier.url });
          }
        }
        previous.push({ url: page.url, body, tokens });
      }
    });
  }
  return flags;
}