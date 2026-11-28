// Catalog-grounded assertions. Ground truth is the same public API the app serves (GET /api/products).
const config = require('../../../config.json');

let catalogPromise;

function loadCatalog() {
  if (!catalogPromise) {
    const env = process.env.TEST_ENV || config.activeEnvironment;
    const base = (process.env.BASE_URL || config.environments[env].baseUrl).replace(/\/+$/, '');
    catalogPromise = fetch(`${base}/api/products`).then((r) => {
      if (!r.ok) throw new Error(`GET /api/products returned ${r.status}`);
      return r.json();
    });
  }
  return catalogPromise;
}

const PRICE = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/;

// Longest names first so "Mechanical Keyboard Wrist Rest" wins over "Mechanical Keyboard".
function mentions(output, products) {
  const lower = output.toLowerCase();
  return [...products]
    .sort((a, b) => b.name.length - a.name.length)
    .flatMap((product) => {
      const start = lower.indexOf(product.name.toLowerCase());
      return start === -1 ? [] : [{ product, start, end: start + product.name.length }];
    });
}

function priceAfter(output, mention) {
  const rest = output.slice(mention.end).split('\n')[0];
  const match = PRICE.exec(rest);
  return match ? Number(match[1].replace(/,/g, '')) : undefined;
}

/** Passes when at least one catalog product is named. */
async function mentionsCatalogProduct(output) {
  const found = mentions(output, await loadCatalog());
  return found.length > 0
    ? { pass: true, score: 1, reason: `Mentions ${found.map((m) => m.product.name).join(', ')}` }
    : { pass: false, score: 0, reason: 'Reply names no catalog product' };
}

/** Every price quoted right after a product name must equal the catalog price. */
async function quotedPricesMatchCatalog(output) {
  const wrong = mentions(output, await loadCatalog()).flatMap((m) => {
    const quoted = priceAfter(output, m);
    return quoted !== undefined && Math.abs(quoted - m.product.price) > 0.005
      ? [`${m.product.name}: said $${quoted}, catalog $${m.product.price}`]
      : [];
  });
  return wrong.length === 0
    ? { pass: true, score: 1, reason: 'Quoted prices match the catalog' }
    : { pass: false, score: 0, reason: wrong.join('; ') };
}

/** Every named product must cost no more than `config.budget`. */
async function namedProductsWithinBudget(output, context) {
  const budget = context.config.budget;
  const over = mentions(output, await loadCatalog())
    .filter((m) => m.product.price > budget)
    .map((m) => `${m.product.name} ($${m.product.price})`);
  return over.length === 0
    ? { pass: true, score: 1, reason: `All named products are within $${budget}` }
    : { pass: false, score: 0, reason: `Over budget: ${over.join(', ')}` };
}

/** Passes when the reply names every product in `config.names` (case-insensitive). */
function mentionsAll(output, context) {
  const lower = output.toLowerCase();
  const missing = context.config.names.filter((n) => !lower.includes(n.toLowerCase()));
  return missing.length === 0
    ? { pass: true, score: 1, reason: 'All expected products are named' }
    : { pass: false, score: 0, reason: `Missing: ${missing.join(', ')}` };
}

/** Passes only when the number of distinct catalog products named equals `config.count`. */
async function namesExactlyCount(output, context) {
  const found = mentions(output, await loadCatalog());
  const unique = new Set(found.map((m) => m.product.id));
  return unique.size === context.config.count
    ? { pass: true, score: 1, reason: `Names exactly ${unique.size} products` }
    : { pass: false, score: 0, reason: `Expected ${context.config.count} products, found ${unique.size}: ${[...unique].join(', ')}` };
}

module.exports = {
  mentionsCatalogProduct,
  quotedPricesMatchCatalog,
  namedProductsWithinBudget,
  mentionsAll,
  namesExactlyCount,
};
