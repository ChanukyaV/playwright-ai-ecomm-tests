import { expect, test } from '@playwright/test';
import { runAgent } from '../../platform/src/lib/agent/agent';
import { runTool } from '../../platform/src/lib/agent/tools';
import { clearCart, getCart } from '../../platform/src/lib/cart-store';
import { PRODUCTS } from '../../platform/src/lib/products';

// No model and no API quota: these call the agent code directly, with its own in-memory cart.

const quantities = () => Object.fromEntries(getCart().map((i) => [i.product.id, i.quantity]));

function geminiReply(part: Record<string, unknown>) {
  return Response.json({ candidates: [{ content: { role: 'model', parts: [part] } }] });
}

test.describe('ShopLab API', () => {
  test.describe('Shopping agent rules', () => {
    test.beforeEach(() => clearCart());

    test('API-51: Agent Tools Enforce Cart Limits', () => {
      const lowStock = PRODUCTS.find((p) => p.stock > 0 && p.stock < 10)!;
      const add = (productId: string, quantity: number) => runTool('add_to_cart', { productId, quantity });
      const maxError = { error: 'Maximum 10 units of one product per order.' };

      expect(add('p2', 11).result).toEqual(maxError);
      expect(add(lowStock.id, lowStock.stock + 1).result).toEqual({
        error: `Only ${lowStock.stock} units of ${lowStock.name} are in stock.`,
      });
      expect(add('p999', 1).ok).toBe(false);
      expect(add('p2', 0).ok).toBe(false);
      expect(quantities()).toEqual({});

      expect(add('p2', 6).ok).toBe(true);
      expect(add('p2', 5).result).toEqual(maxError);
      expect(runTool('update_cart_item', { productId: 'p2', quantity: 11 }).result).toEqual(maxError);
      expect(quantities()).toEqual({ p2: 6 });
    });

    test('API-52: Agent Does Not Hide A Cart Change When The Model Fails', async () => {
      const realFetch = globalThis.fetch;
      const realKey = process.env.GEMINI_API_KEY;
      let modelCalls = 0;
      let outcome: string;

      // The fake model asks to add an item, then is rate limited before it can reply.
      process.env.GEMINI_API_KEY = 'fake-key';
      globalThis.fetch = async () =>
        ++modelCalls === 1
          ? geminiReply({ functionCall: { name: 'add_to_cart', args: { productId: 'p2' } } })
          : new Response('fake rate limit, expected by API-52', { status: 429 });
      try {
        outcome = await runAgent('Add a Mechanical Keyboard').then(
          () => 'replied',
          () => 'error',
        );
      } finally {
        globalThis.fetch = realFetch;
        if (realKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = realKey;
      }
      expect(modelCalls).toBe(2);

      test.fail(true, 'BUG: the item stays in the cart but the customer only sees an error.');
      expect({ outcome, cart: quantities() }).not.toEqual({ outcome: 'error', cart: { p2: 1 } });
    });
  });
});
