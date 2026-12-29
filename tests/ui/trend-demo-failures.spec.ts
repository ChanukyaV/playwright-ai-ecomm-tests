import { expect, test } from '@playwright/test';
import { HomePage } from '../../pages/home.page';

test.describe('ShopLab UI - Trend Demo Failures', () => {
  for (let index = 1; index <= 10; index += 1) {
    const id = String(29 + index).padStart(2, '0');

    test(`UI-${id}: Demonstrate UI Pass Rate Decline ${index}`, async ({
      page,
    }) => {
      const homePage = new HomePage(page);

      // Open the products page.
      await homePage.navigate();

      // Verify the deliberately incorrect trend demonstration heading.
      await expect(homePage.heading).toHaveText(`Trend Demo Failure ${index}`);
    });
  }
});
