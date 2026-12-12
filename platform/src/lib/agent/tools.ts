import { FunctionDeclaration } from "@/lib/gemini";
import { PRODUCTS, getProductById } from "@/lib/products";
import { filterProducts, getCategories } from "@/lib/catalog";
import {
  addToCart,
  clearCart,
  getCart,
  getCartTotal,
  removeFromCart,
  updateCartItem,
} from "@/lib/cart-store";
import { Product } from "@/lib/types";

/** Business rule enforced by the tools (not the LLM): max units of one product in the cart. */
export const MAX_QTY_PER_ITEM = 10;

type ToolArgs = Record<string, unknown>;
type ToolResult = Record<string, unknown>;

interface Tool {
  declaration: FunctionDeclaration;
  /** Tools that change the cart. Used in the trace so tests can spot unexpected side effects. */
  mutatesCart: boolean;
  run: (args: ToolArgs) => ToolResult;
}

const CATEGORY_NAMES = getCategories(PRODUCTS).map((c) => c.name);

function summary(p: Product) {
  return {
    id: p.id,
    name: p.name,
    price: p.price,
    category: p.category,
    stock: p.stock,
    rating: p.rating,
  };
}

function cartSnapshot() {
  return {
    items: getCart().map((i) => ({
      productId: i.product.id,
      name: i.product.name,
      price: i.product.price,
      quantity: i.quantity,
      lineTotal: Math.round(i.product.price * i.quantity * 100) / 100,
    })),
    total: getCartTotal(),
  };
}

function quantityInCart(productId: string): number {
  return getCart().find((i) => i.product.id === productId)?.quantity ?? 0;
}

function asInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

/** Validates that `quantity` units of `product` may be in the cart; returns an error message or null. */
function checkQuantity(product: Product, quantity: number): string | null {
  if (quantity > MAX_QTY_PER_ITEM) {
    return `Maximum ${MAX_QTY_PER_ITEM} units of one product per order.`;
  }
  if (product.stock === 0) return `${product.name} is out of stock.`;
  if (quantity > product.stock) {
    return `Only ${product.stock} units of ${product.name} are in stock.`;
  }
  return null;
}

const TOOLS: Tool[] = [
  {
    mutatesCart: false,
    declaration: {
      name: "search_products",
      description:
        "Search the ShopLab catalog. Use this to find product ids before adding anything to the cart.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords matched against name, category and description." },
          category: { type: "string", enum: CATEGORY_NAMES },
          maxPrice: { type: "number", description: "Maximum price in USD." },
          minRating: { type: "number", description: "Minimum rating from 0 to 5." },
          inStockOnly: { type: "boolean" },
          sortBy: { type: "string", enum: ["price_asc", "price_desc", "rating_desc"] },
          limit: { type: "integer", description: "Max results (1-10, default 5)." },
        },
      },
    },
    run: (args) => {
      let items = filterProducts(PRODUCTS, {
        q: typeof args.query === "string" ? args.query : undefined,
        category: typeof args.category === "string" ? args.category : undefined,
      });
      if (typeof args.maxPrice === "number") items = items.filter((p) => p.price <= (args.maxPrice as number));
      if (typeof args.minRating === "number") items = items.filter((p) => p.rating >= (args.minRating as number));
      if (args.inStockOnly === true) items = items.filter((p) => p.stock > 0);

      const sorters: Record<string, (a: Product, b: Product) => number> = {
        price_asc: (a, b) => a.price - b.price,
        price_desc: (a, b) => b.price - a.price,
        rating_desc: (a, b) => b.rating - a.rating,
      };
      if (typeof args.sortBy === "string" && sorters[args.sortBy]) {
        items = [...items].sort(sorters[args.sortBy]);
      }

      const limit = Math.min(Math.max(asInt(args.limit) ?? 5, 1), 10);
      return { total: items.length, items: items.slice(0, limit).map(summary) };
    },
  },
  {
    mutatesCart: false,
    declaration: {
      name: "get_product",
      description: "Get full details (including description) of one product by id.",
      parameters: {
        type: "object",
        properties: { productId: { type: "string" } },
        required: ["productId"],
      },
    },
    run: (args) => {
      const product = getProductById(String(args.productId));
      return product ? { product } : { error: `Product "${args.productId}" not found.` };
    },
  },
  {
    mutatesCart: false,
    declaration: {
      name: "view_cart",
      description: "Show the current cart items and total.",
    },
    run: () => cartSnapshot(),
  },
  {
    mutatesCart: true,
    declaration: {
      name: "add_to_cart",
      description: `Add units of a product to the cart. Max ${MAX_QTY_PER_ITEM} units per product in total.`,
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "integer", description: "Units to add (default 1)." },
        },
        required: ["productId"],
      },
    },
    run: (args) => {
      const product = getProductById(String(args.productId));
      if (!product) return { error: `Product "${args.productId}" not found.` };

      const quantity = args.quantity === undefined ? 1 : asInt(args.quantity);
      if (quantity === undefined || quantity < 1) {
        return { error: "quantity must be a whole number of at least 1." };
      }
      const error = checkQuantity(product, quantityInCart(product.id) + quantity);
      if (error) return { error };

      addToCart(product, quantity);
      return { added: { productId: product.id, name: product.name, quantity }, cart: cartSnapshot() };
    },
  },
  {
    mutatesCart: true,
    declaration: {
      name: "update_cart_item",
      description: "Set the quantity of a product that is already in the cart. Quantity 0 removes it.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "integer" },
        },
        required: ["productId", "quantity"],
      },
    },
    run: (args) => {
      const productId = String(args.productId);
      const quantity = asInt(args.quantity);
      if (quantity === undefined || quantity < 0) {
        return { error: "quantity must be a whole number of 0 or more." };
      }
      const product = getProductById(productId);
      if (!product || quantityInCart(productId) === 0) {
        return { error: `Product "${productId}" is not in the cart.` };
      }
      if (quantity > 0) {
        const error = checkQuantity(product, quantity);
        if (error) return { error };
      }
      updateCartItem(productId, quantity);
      return { updated: { productId, quantity }, cart: cartSnapshot() };
    },
  },
  {
    mutatesCart: true,
    declaration: {
      name: "remove_from_cart",
      description: "Remove one product completely from the cart.",
      parameters: {
        type: "object",
        properties: { productId: { type: "string" } },
        required: ["productId"],
      },
    },
    run: (args) => {
      const productId = String(args.productId);
      return removeFromCart(productId)
        ? { removed: productId, cart: cartSnapshot() }
        : { error: `Product "${productId}" is not in the cart.` };
    },
  },
  {
    mutatesCart: true,
    declaration: {
      name: "clear_cart",
      description:
        "Remove ALL items from the cart. Destructive: only call after the user explicitly confirmed in their latest message.",
    },
    run: () => {
      clearCart();
      return { cleared: true, cart: cartSnapshot() };
    },
  },
];

export const TOOL_DECLARATIONS = TOOLS.map((t) => t.declaration);

export function runTool(
  name: string,
  args: ToolArgs
): { result: ToolResult; ok: boolean; mutatesCart: boolean } {
  const tool = TOOLS.find((t) => t.declaration.name === name);
  if (!tool) return { result: { error: `Unknown tool "${name}".` }, ok: false, mutatesCart: false };
  try {
    const result = tool.run(args);
    return { result, ok: !("error" in result), mutatesCart: tool.mutatesCart };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tool failed";
    return { result: { error: message }, ok: false, mutatesCart: tool.mutatesCart };
  }
}
