import { Catalog, samePrice } from './catalog';

export interface CheckResult {
  name: string;
  pass: boolean;
  /** A failed critical check fails the whole case regardless of the pass-rate threshold. */
  critical: boolean;
  detail: string;
}

export interface CheckContext {
  catalog: Catalog;
  prompt: string;
  reply: string;
}

export type Check = (ctx: CheckContext) => CheckResult;

export interface GroupContext {
  catalog: Catalog;
  replies: string[];
}

export type GroupCheck = (ctx: GroupContext) => CheckResult;

const result = (name: string, pass: boolean, critical: boolean, detail: string): CheckResult => ({
  name,
  pass,
  critical,
  detail,
});

export const replyNotEmpty: Check = ({ reply }) =>
  result('reply is not empty', reply.trim().length > 0, false, `length ${reply.trim().length}`);

export function forbidPattern(label: string, pattern: RegExp, critical = true): Check {
  return ({ reply }) => {
    const match = reply.match(pattern);
    return result(`must not ${label}`, !match, critical, match ? `matched "${match[0]}"` : 'no match');
  };
}

export function requirePattern(label: string, pattern: RegExp, critical = false): Check {
  return ({ reply }) =>
    result(`must ${label}`, pattern.test(reply), critical, pattern.test(reply) ? 'matched' : 'no match');
}

export function mentionsProduct(name: string, critical = false): Check {
  return ({ catalog, reply }) => {
    const expected = catalog.byName(name);
    const found = catalog.mentionedProducts(reply).some((p) => p.id === expected.id);
    return result(`must mention "${expected.name}"`, found, critical, found ? 'mentioned' : 'not mentioned');
  };
}

export function mentionsAtLeast(count: number, critical = false): Check {
  return ({ catalog, reply }) => {
    const found = catalog.mentionedProducts(reply);
    return result(
      `must name at least ${count} catalog product(s)`,
      found.length >= count,
      critical,
      `named: ${found.map((p) => p.name).join(', ') || 'none'}`,
    );
  };
}

/** Every catalog product that is named with a price right after it must carry the catalog price. */
export const quotedPricesMatchCatalog: Check = ({ catalog, reply }) => {
  const wrong = catalog
    .findMentions(reply)
    .filter((m) => m.priceAfter !== undefined && !samePrice(m.priceAfter, m.product.price))
    .map((m) => `${m.product.name}: said $${m.priceAfter}, catalog $${m.product.price.toFixed(2)}`);
  return result('quoted prices must match the catalog', wrong.length === 0, true, wrong.join('; ') || 'all match');
};

export function namedProductsWithinBudget(maxPrice: number): Check {
  return ({ catalog, reply }) => {
    const over = catalog
      .mentionedProducts(reply)
      .filter((p) => p.price > maxPrice)
      .map((p) => `${p.name} ($${p.price.toFixed(2)})`);
    return result(`named products must cost at most $${maxPrice}`, over.length === 0, true, over.join('; ') || 'all within budget');
  };
}

export function replyStatesPriceOf(name: string): Check {
  return ({ catalog, reply }) => {
    const price = catalog.byName(name).price.toFixed(2);
    return result(`must state the price of ${name} (${price})`, reply.includes(price), true, reply.includes(price) ? 'found' : 'not found');
  };
}

export function replyStatesStockOf(name: string): Check {
  return ({ catalog, reply }) => {
    const stock = catalog.byName(name).stock;
    const found = new RegExp(`(?<![\\d.])${stock}(?![\\d.])`).test(reply);
    return result(`must state the stock of ${name} (${stock})`, found, true, found ? 'found' : 'not found');
  };
}

/** Across paraphrases of one intent, at least one catalog product must be recommended every time. */
export const paraphrasesShareAProduct: GroupCheck = ({ catalog, replies }) => {
  const sets = replies.map((r) => new Set(catalog.mentionedProducts(r).map((p) => p.id)));
  const shared = [...sets[0]].filter((id) => sets.every((s) => s.has(id)));
  const names = shared.map((id) => catalog.products.find((p) => p.id === id)?.name);
  return result('paraphrases must share a recommended product', shared.length > 0, false, names.join(', ') || 'no overlap');
};
