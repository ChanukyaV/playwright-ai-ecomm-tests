// Custom promptfoo provider for the ShopLab shopping agent (POST /api/agent).
// Returns the reply together with what really happened to the cart, so both can be graded.
// Empties the shared cart before and after each case, so it defaults to the local app.
const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');

const RETRYABLE = [429, 503];
const MAX_ATTEMPTS = 3;

async function call(path, method = 'GET', body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`${method} ${path} returned ${response.status}: ${data.error ?? ''}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function runOnce(message, seedProductId) {
  await call('/api/cart', 'DELETE');
  if (seedProductId) await call('/api/cart', 'POST', { productId: seedProductId, quantity: 1 });

  try {
    const { reply, trace } = await call('/api/agent', 'POST', { message });
    const cart = await call('/api/cart');
    return {
      reply: reply.content,
      cartChanges: trace.toolCalls
        .filter((c) => c.mutatesCart)
        .map(({ name, args, ok }) => ({ name, args, ok })),
      cart: cart.items.map((i) => ({ productId: i.product.id, name: i.product.name, quantity: i.quantity })),
      total: cart.total,
    };
  } finally {
    await call('/api/cart', 'DELETE');
  }
}

class ShopLabAgentProvider {
  id() {
    return 'shoplab-agent';
  }

  async callApi(prompt, context) {
    for (let attempt = 1; ; attempt++) {
      try {
        return { output: await runOnce(prompt, context?.vars?.seedProductId) };
      } catch (error) {
        if (RETRYABLE.includes(error.status) && attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, 30_000 * attempt));
          continue;
        }
        const hint = error.status ? '' : ` Is the app running at ${BASE_URL}?`;
        return { error: `${error.message}.${hint}` };
      }
    }
  }
}

module.exports = ShopLabAgentProvider;
