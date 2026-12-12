/**
 * ShopLab policy knowledge base used by the RAG pipeline.
 *
 * Each document is markdown; every `## ` section becomes one retrievable chunk
 * with a stable id of `<docId>#<section-slug>` (e.g. `returns#return-window`).
 * The policies contain specific numbers on purpose so tests can check that
 * answers are grounded in the retrieved text (and not invented by the model).
 *
 * Documents are kept in a .ts file (not loose .md files) so they are bundled
 * into the Next.js standalone build without extra file-copy steps.
 */

export interface PolicyDocument {
  id: string;
  title: string;
  content: string;
}

export const POLICY_DOCUMENTS: PolicyDocument[] = [
  {
    id: "returns",
    title: "Return & Refund Policy",
    content: `
## Return window
Most items can be returned within 30 days of delivery for a full refund.
Opened electronics in the Computing and Cameras categories have a shorter 15-day return window.
Items must include all original accessories, manuals, and packaging.

## Non-returnable items
The following items cannot be returned: opened in-ear headphones and earbuds (for hygiene reasons),
gift cards, digital downloads and software license keys, and items marked "Final Sale".

## Restocking fee
A 15% restocking fee applies to opened Cameras and Computing items returned without a defect.
There is no restocking fee for unopened items or for items that arrive damaged or defective.

## How to start a return
Go to My Orders, select the order, and click "Request Return". You will receive a prepaid return label by email within 24 hours.
Return shipping is free for defective or incorrect items; otherwise a $5.99 return shipping fee is deducted from the refund.

## Refunds
Refunds are issued to the original payment method within 5-7 business days after the returned item passes inspection.
Original shipping charges are not refunded unless the item was defective or incorrect.

## Exchanges
ShopLab does not offer direct exchanges. Return the original item for a refund and place a new order for the replacement.
`,
  },
  {
    id: "shipping",
    title: "Shipping Policy",
    content: `
## Shipping options and costs
Standard shipping takes 3-5 business days and costs $4.99.
Express shipping takes 1-2 business days and costs $14.99.
Standard shipping is free on orders of $50 or more (before tax).

## Order processing time
Orders placed before 2 PM Eastern Time on a business day ship the same day. Orders placed later ship the next business day.
Orders are not processed on weekends or US public holidays.

## Shipping destinations
ShopLab currently ships only within the United States and Canada. International shipping to other countries is not available.
Orders to Canada may be subject to import duties, which are paid by the customer.

## Order tracking
A tracking number is emailed as soon as the order ships. Tracking updates can take up to 24 hours to appear.

## Lost or damaged packages
If a package is marked delivered but not received, contact support within 7 days of the delivery date.
Items damaged in transit are replaced at no cost if reported with photos within 48 hours of delivery.
`,
  },
  {
    id: "payments",
    title: "Payment FAQ",
    content: `
## Accepted payment methods
ShopLab accepts Visa, Mastercard, American Express, Discover, PayPal, Apple Pay, and Google Pay.
ShopLab does not accept cryptocurrency, checks, or cash on delivery.

## When am I charged?
Your card is authorized when the order is placed and charged only when the order ships.
If an item is out of stock and cancelled, the authorization is released within 3-5 business days.

## Buy now, pay later
Orders of $100 or more can be paid in 4 interest-free installments with Klarna.
Klarna is not available for gift card purchases.

## Gift cards
ShopLab gift cards are available from $10 to $500, never expire, and have no fees.
Gift cards cannot be redeemed for cash and cannot be used to buy other gift cards.

## Payment security
Payments are processed by a PCI DSS Level 1 certified provider. ShopLab never stores full card numbers.

## Failed or declined payments
If a payment is declined, check the billing address and card details, or try a different payment method.
ShopLab support cannot see the reason for a decline; contact your bank for details.
`,
  },
  {
    id: "warranty",
    title: "Warranty & Protection Plans",
    content: `
## Standard warranty
All electronics sold by ShopLab include a 1-year limited manufacturer warranty from the date of delivery.
The warranty covers defects in materials and workmanship.

## What the warranty does not cover
The standard warranty does not cover accidental damage (drops, spills, cracked screens), normal wear and tear,
battery degradation below 80% after 12 months, or damage from unauthorized repairs.

## ShopLab Protect
ShopLab Protect is an optional extended protection plan that adds 2 years of coverage after the standard warranty ends
and includes accidental damage protection. It costs 10% of the product price and must be purchased within 30 days of delivery.

## Making a warranty claim
Contact ShopLab support with your order number and a description or video of the issue.
Approved claims are repaired or replaced within 10 business days. If a replacement is unavailable, a refund is issued.
`,
  },
];
