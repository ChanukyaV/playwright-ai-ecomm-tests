import { PolicyDocument } from "./documents";

export interface Chunk {
  /** Stable id: `<docId>#<section-slug>`, e.g. `returns#return-window`. */
  id: string;
  docId: string;
  docTitle: string;
  section: string;
  text: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Splits each document into one chunk per `## ` section. */
export function chunkDocuments(documents: PolicyDocument[]): Chunk[] {
  const chunks: Chunk[] = [];

  for (const doc of documents) {
    const sections = doc.content.split(/^## /m).slice(1);
    for (const section of sections) {
      const [heading, ...body] = section.split("\n");
      const title = heading.trim();
      chunks.push({
        id: `${doc.id}#${slugify(title)}`,
        docId: doc.id,
        docTitle: doc.title,
        section: title,
        text: body.join("\n").trim(),
      });
    }
  }

  return chunks;
}
