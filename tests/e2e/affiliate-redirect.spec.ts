import { expect, test } from '@playwright/test';

test('flight details show airline and OTA choices and request a tracked redirect after click', async ({ page }) => {
  const requested: string[] = [];
  await page.route('**/api/v1/saved-flights**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.route('**/api/v1/offers/offer-phase1-123', async (route) => {
    requested.push('offer');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        offerToken: 'offer-phase1-123',
        providerCode: 'SABRE',
        price: { amount: '14200.00', currency: 'INR' },
        itinerary: [{
          legNumber: 1, origin: 'BLR', destination: 'DXB', departureDate: '2027-01-05',
          segments: [{
            origin: 'BLR', destination: 'DXB', carrierCode: 'EK', flightNumber: 'EK567',
            departureAt: '2027-01-05T07:00:00Z', arrivalAt: '2027-01-05T11:00:00Z',
            durationMinutes: 240,
          }],
          durationMinutes: 240, stopCount: 0,
        }],
        stops: 0, totalDurationMinutes: 240,
        checkedAt: '2026-12-07T07:00:00Z', expiresAt: '2026-12-07T08:00:00Z',
        affiliateRedirectAvailable: false,
      }),
    });
  });
  await page.route('**/api/v1/offers/offer-phase1-123/partners', async (route) => {
    requested.push('partners');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        { partnerCode: 'EK_DIRECT', partnerName: 'Emirates', partnerType: 'AIRLINE', linkType: 'SEARCH_PAGE', displayLabel: 'Search on partner', offerExpiresAt: '2026-12-07T08:00:00Z' },
        { partnerCode: 'OTA_A', partnerName: 'Travel partner', partnerType: 'OTA', linkType: 'AFFILIATE_DEEP_LINK', displayLabel: 'Continue to partner', offerExpiresAt: '2026-12-07T08:00:00Z' },
      ]),
    });
  });
  await page.route('**/api/v1/affiliate-clicks', async (route) => {
    requested.push('click');
    expect(route.request().postDataJSON()).toEqual({
      offerToken: 'offer-phase1-123',
      partnerCode: 'OTA_A',
    });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        clickToken: '0123456789abcdefghijklmnopqrstuv',
        redirectUrl: '/api/v1/affiliate-redirects/0123456789abcdefghijklmnopqrstuv',
        partnerName: 'Travel partner',
        partnerType: 'OTA',
        linkType: 'AFFILIATE_DEEP_LINK',
        expiresAt: '2026-12-07T07:05:00Z',
      }),
    });
  });
  await page.route('**/api/v1/affiliate-redirects/0123456789abcdefghijklmnopqrstuv', async (route) => {
    requested.push('redirect');
    await route.fulfill({ status: 302, headers: { location: 'https://travel.example/flight-search' } });
  });
  await page.route('https://travel.example/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Partner site</h1>' });
  });

  await page.goto('/flights/offer-phase1-123?from=BLR&to=DXB&departure=2027-01-05&adults=1&cabin=ECONOMY&trip=ONE_WAY&source=backend');
  await expect(page.getByRole('heading', { name: 'Flight itinerary' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Emirates/ })).toBeVisible();
  const otaButton = page.getByRole('button', { name: /Travel partner/ });
  await expect(otaButton).toBeVisible();
  await otaButton.click();
  await expect(page).toHaveURL('https://travel.example/flight-search');
  expect(requested).toEqual(['offer', 'partners', 'click', 'redirect']);
});
