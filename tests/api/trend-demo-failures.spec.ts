import { expect, test } from '@playwright/test';

test.describe('ShopLab API - Trend Demo Failures', () => {
  for (let index = 1; index <= 8; index += 1) {
    const id = String(30 + index).padStart(2, '0');

    test(`API-${id}: Demonstrate API Pass Rate Decline ${index}`, async ({
      request,
    }) => {
      const response = await request.get('/api/products');

      expect(response.status()).toBe(418);
      await expect(response.json()).resolves.toMatchObject({
        trendDemo: `api-failure-${index}`,
      });
    });
  }
});
