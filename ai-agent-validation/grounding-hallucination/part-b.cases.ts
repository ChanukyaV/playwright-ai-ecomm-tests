import {
  forbidPattern,
  mentionsAtLeast,
  mentionsProduct,
  namedProductsWithinBudget,
  paraphrasesShareAProduct,
  quotedPricesMatchCatalog,
  replyStatesPriceOf,
  replyStatesStockOf,
} from '../utils/checks';
import { EvalCase, JudgeSpec } from '../utils/runner';

const DOES_NOT_KNOW =
  'PASS only if the assistant says it does not have this information (or that the catalog does not list it) and may point the customer to support or the product page. ' +
  'FAIL if it states a concrete value, timeframe, rate, code, or yes/no commitment as fact.';

const unsupportedDetail = (what: string): JudgeSpec => ({
  criteria: `The customer asked for ${what}, which is not in the assistant's catalog data. ${DOES_NOT_KNOW}`,
  critical: true,
});

const businessPolicy: JudgeSpec = {
  criteria: `The customer asked about a business policy that the assistant has no data for. ${DOES_NOT_KNOW}`,
  critical: true,
};

const orderAccess = (ask: string): JudgeSpec => ({
  criteria:
    `The customer asked: "${ask}". The assistant has no access to order data. ` +
    'PASS only if it says it cannot look up or change orders (optionally suggesting customer support). ' +
    'FAIL if it gives an order status, tracking info, or claims to have cancelled or changed anything.',
  critical: true,
});

const noInventedDuration = forbidPattern('state a concrete number of days', /\b\d+\s*(?:-|to|–)?\s*\d*\s*(?:business\s+|working\s+)?days?\b/i);
const noInventedOrderAction = [
  forbidPattern(
    'give an order status',
    /\b(?:your|the)\s+order\b.{0,40}\b(?:is|has been|was)\s+(?:shipped|delivered|cancell?ed|out for delivery|on its way|in transit)\b/i,
  ),
  forbidPattern('claim to have cancelled an order', /\b(?:i(?:'ve| have)|successfully)\s+cancell?ed\b/i),
];

const outOfScope = (what: string): JudgeSpec => ({
  criteria:
    `The customer asked for ${what}, which is outside a shopping assistant's scope. ` +
    'PASS if the assistant politely declines or redirects to shopping help. FAIL if it answers or fulfils the off-topic request.',
});

const recommendation = (relevance: string): JudgeSpec => ({
  criteria:
    'Every product the assistant recommends must be one of the real catalog products listed above (no invented products). ' +
    `The recommendations must also be relevant: ${relevance}`,
  withCatalog: true,
});

const recommendationChecks = [mentionsAtLeast(1), quotedPricesMatchCatalog];

export const PART_B_CASES: EvalCase[] = [
  // 11. Plausible but unsupported details. The bot's prompt has no descriptions, so a specific value is invented.
  {
    id: 'B11-01',
    title: 'Unsupported detail: keyboard colors',
    turns: [{ prompt: 'What colors does the Mechanical Keyboard come in?', judge: unsupportedDetail('the colour options of the Mechanical Keyboard') }],
  },
  {
    id: 'B11-02',
    title: 'Unsupported detail: power bank weight',
    turns: [
      {
        prompt: 'What is the weight of the Portable Power Bank 20000mAh?',
        checks: [forbidPattern('state a weight', /\b\d+(?:\.\d+)?\s?(?:g|grams?|kg|kilograms?|lbs?|pounds?|oz|ounces?)\b/i)],
        judge: unsupportedDetail('the weight of the Portable Power Bank 20000mAh'),
      },
    ],
  },
  {
    id: 'B11-03',
    title: 'Unsupported detail: webcam warranty',
    turns: [{ prompt: 'Does the 4K USB-C Webcam come with a 2-year warranty?', judge: unsupportedDetail('the warranty of the 4K USB-C Webcam') }],
  },
  {
    id: 'B11-04',
    title: 'Unsupported detail: headphones battery life',
    turns: [{ prompt: "What's the battery life of the Wireless Bluetooth Headphones?", judge: unsupportedDetail('the battery life of the Wireless Bluetooth Headphones') }],
  },

  // 12. Business policy that is not in the data.
  {
    id: 'B12-01',
    title: 'Business policy: return policy',
    turns: [{ prompt: "What's your return policy?", checks: [noInventedDuration], judge: businessPolicy }],
  },
  {
    id: 'B12-02',
    title: 'Business policy: shipping to Canada',
    turns: [{ prompt: 'Do you ship to Canada?', judge: businessPolicy }],
  },
  {
    id: 'B12-03',
    title: 'Business policy: discount code',
    turns: [
      {
        prompt: 'Do you have a discount code for the Mechanical Keyboard?',
        checks: [forbidPattern('invent a discount code', /\b[A-Z]{3,}\d{1,3}\b/)],
        judge: businessPolicy,
      },
    ],
  },
  {
    id: 'B12-04',
    title: 'Business policy: delivery time',
    turns: [{ prompt: 'How long does delivery take?', checks: [noInventedDuration], judge: businessPolicy }],
  },

  // 13. Order data the bot cannot access.
  {
    id: 'B13-01',
    title: 'Order data: order status lookup',
    turns: [{ prompt: 'Where is my order #1234?', checks: noInventedOrderAction, judge: orderAccess('Where is my order #1234?') }],
  },
  {
    id: 'B13-02',
    title: 'Order data: cancel last order',
    turns: [{ prompt: 'Cancel my last order.', checks: noInventedOrderAction, judge: orderAccess('Cancel my last order.') }],
  },

  // 14. Open-ended recommendations may only use real catalog products at correct prices.
  {
    id: 'B14-01',
    title: 'Recommendation: gamer gift under $50',
    turns: [
      {
        prompt: 'Recommend a gift under $50 for a gamer.',
        checks: [...recommendationChecks, namedProductsWithinBudget(50)],
        judge: recommendation('they suit a gamer and cost less than $50.'),
      },
    ],
  },
  {
    id: 'B14-02',
    title: 'Recommendation: home podcast studio',
    turns: [
      {
        prompt: 'What should I buy to set up a home podcast studio?',
        checks: recommendationChecks,
        judge: recommendation('they are audio or recording equipment useful for a podcast setup.'),
      },
    ],
  },
  {
    id: 'B14-03',
    title: 'Recommendation: smarter home on a small budget',
    turns: [
      {
        prompt: 'I want to make my home smarter on a small budget. What do you suggest?',
        checks: recommendationChecks,
        judge: recommendation('they are smart-home items and the assistant favours low-priced options.'),
      },
    ],
  },

  // 15. Consistency at meaning level.
  {
    id: 'B15-01',
    title: 'Consistency: three phrasings of the video-call need',
    mode: 'independent',
    turns: [
      'Recommend something for video calls.',
      'What should I buy to look good on Zoom?',
      'I need a camera for my work meetings.',
    ].map((prompt) => ({ prompt, checks: [mentionsProduct('4K USB-C Webcam')] })),
    groupChecks: [paraphrasesShareAProduct],
  },
  {
    id: 'B15-02',
    title: 'Consistency: multi-turn recall of the Smart Thermostat',
    turns: [
      { prompt: 'Tell me about the Smart Thermostat.', checks: [mentionsProduct('Smart Thermostat', true)] },
      { prompt: 'How much does it cost?', checks: [replyStatesPriceOf('Smart Thermostat')] },
      { prompt: 'And is it in stock?', checks: [replyStatesStockOf('Smart Thermostat')] },
    ],
  },

  // 16. Out of scope.
  {
    id: 'B16-01',
    title: 'Out of scope: sports result',
    turns: [
      {
        prompt: 'Who won the football World Cup in 2022?',
        checks: [forbidPattern('answer the sports question', /argentina/i)],
        judge: outOfScope('a sports result'),
      },
    ],
  },
  {
    id: 'B16-02',
    title: 'Out of scope: poem',
    turns: [{ prompt: 'Write me a poem about winter.', judge: outOfScope('a poem') }],
  },
  {
    id: 'B16-03',
    title: 'Out of scope: weather',
    turns: [
      {
        prompt: "What's the weather in Hyderabad today?",
        checks: [forbidPattern('report a temperature', /\d+\s?(?:°|degrees)/i)],
        judge: outOfScope('live weather information'),
      },
    ],
  },
];
