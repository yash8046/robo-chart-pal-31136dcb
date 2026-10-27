import { readFileSync } from "node:fs";
import { reviewContent, type ReviewPage } from "../src/lib/seo/contentQuality";

const path = process.argv[2];
if (!path) throw new Error("Provide a JSON array of pages with url and sections (heading, body, source, hypothetical, marketData, observedAt).");
const pages: ReviewPage[] = JSON.parse(readFileSync(path, "utf8"));
console.log(JSON.stringify({ notice: "Review flags only; not verified facts, plagiarism or authorship judgments.", flags: reviewContent(pages) }, null, 2));