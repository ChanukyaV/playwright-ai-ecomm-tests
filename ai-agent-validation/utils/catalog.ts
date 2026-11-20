import { APIRequestContext } from '@playwright/test';

export interface CatalogProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  stock: number;
  rating: number;
}

export interface ProductMention {
  product: CatalogProduct;
  start: number;
  end: number;
  /** First $ price that follows the mention on the same line, if any. */
  priceAfter?: number;
}

const PRICE_PATTERN = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/;

/** Ground truth for the chat agent, loaded from the same public API the app serves. */
export class Catalog {
  private readonly aliases: { alias: string; product: CatalogProduct }[];

  constructor(readonly products: CatalogProduct[]) {
    const entries: { alias: string; product: CatalogProduct }[] = [];
    for (const product of products) {
      const full = product.name.toLowerCase();
      entries.push({ alias: full, product });
      const withoutParens = full.replace(/\s*\([^)]*\)/g, '').trim();
      if (withoutParens !== full && withoutParens.length >= 8) {
        entries.push({ alias: withoutParens, product });
      }
    }
    // Longest first so "Mechanical Keyboard Wrist Rest" wins over "Mechanical Keyboard".
    this.aliases = entries.sort((a, b) => b.alias.length - a.alias.length);
  }

  static async load(request: APIRequestContext): Promise<Catalog> {
    const response = await request.get('/api/products');
    if (!response.ok()) {
      throw new Error(`Cannot load catalog ground truth: GET /api/products returned ${response.status()}`);
    }
    return new Catalog((await response.json()) as CatalogProduct[]);
  }

  get names(): string[] {
    return this.products.map((p) => p.name);
  }

  byName(name: string): CatalogProduct {
    const found = this.products.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!found) throw new Error(`Product "${name}" is not in the catalog ground truth`);
    return found;
  }

  inCategory(category: string): CatalogProduct[] {
    return this.products.filter((p) => p.category.toLowerCase() === category.toLowerCase());
  }

  cheapestIn(category: string): CatalogProduct {
    return [...this.inCategory(category)].sort((a, b) => a.price - b.price)[0];
  }

  /** Catalog products named in `text`, in order of appearance, with the price quoted right after each. */
  findMentions(text: string): ProductMention[] {
    const lower = text.toLowerCase();
    const taken: { start: number; end: number }[] = [];
    const mentions: ProductMention[] = [];

    for (const { alias, product } of this.aliases) {
      let from = 0;
      while (true) {
        const start = lower.indexOf(alias, from);
        if (start === -1) break;
        const end = start + alias.length;
        from = end;
        if (taken.some((t) => start < t.end && end > t.start)) continue;
        taken.push({ start, end });
        mentions.push({ product, start, end });
      }
    }

    mentions.sort((a, b) => a.start - b.start);
    mentions.forEach((mention, i) => {
      const next = mentions[i + 1]?.start ?? text.length;
      const newline = text.indexOf('\n', mention.end);
      const limit = newline === -1 ? next : Math.min(next, newline);
      const match = PRICE_PATTERN.exec(text.slice(mention.end, limit));
      if (match) mention.priceAfter = Number(match[1].replace(/,/g, ''));
    });

    return mentions;
  }

  mentionedProducts(text: string): CatalogProduct[] {
    const unique = new Map<string, CatalogProduct>();
    for (const { product } of this.findMentions(text)) unique.set(product.id, product);
    return [...unique.values()];
  }
}

export function samePrice(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}
