import { expect, test } from "@playwright/test";

test.describe("Release 2.4 Landing Hero, Studio Imagery & Portal Search E2E", () => {
  test("Landing hero tabs, swipe, WebP images, search prefill & Portal Rent-a-Car typeahead work with zero errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const badResponses: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Open Public Landing at 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("landing-hero-showcase")).toBeVisible();
    await expect(page.getByTestId("hero-car-title")).toContainText(/2025 Lexus LX 600/i);

    // Hero WebP cutout loaded cleanly (naturalWidth > 0)
    const heroImgOk = await page.evaluate(() => {
      const img = document.querySelector('[data-testid="landing-hero-stage"] img') as HTMLImageElement | null;
      return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.includes("/cars/hero/"));
    });
    expect(heroImgOk).toBe(true);

    // 2. Test Hero swipe via Next button & Keyboard
    await page.getByTestId("hero-next-btn").click();
    await expect(page.getByTestId("hero-car-title")).toContainText(/Patrol Platinum V8/i);

    await page.getByTestId("landing-hero-stage").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("hero-car-title")).toContainText(/E300 AMG/i);

    // Switch Hero category tabs: SUV and Economy
    await page.getByTestId("hero-tab-suv").click();
    await expect(page.getByTestId("hero-car-title")).toContainText(/Land Cruiser 300 VXR/i);
    await page.getByTestId("hero-tab-economy").click();
    await expect(page.getByTestId("hero-car-title")).toContainText(/Sonata Hybrid Limited/i);

    // 3. Submit Booking Search Strip -> inline Customer sign-in -> /portal/cars with SUV prefill
    await page.getByTestId("hero-tab-suv").click();
    await page.getByTestId("landing-search-submit").click();
    await expect(page.getByTestId("inline-signin-selection-preview")).toBeVisible();

    await page.getByPlaceholder("guest@example.ae").fill("layla.demo@example.ae");
    await page.getByTestId("inline-customer-submit").click();
    await page.waitForURL(/#\/portal\/cars\?category=suv/);

    // 4. Verify Portal Rent a Car category tab & sticky typeahead search
    await expect(page.getByTestId("portal-cat-tab-suv")).toHaveAttribute("aria-selected", "true");
    const searchInput = page.getByTestId("portal-cars-search-input");
    await searchInput.fill("Prado");
    await expect(page.getByTestId("portal-cars-suggestions")).toBeVisible();
    await searchInput.press("Enter");
    await expect(page.getByTestId("portal-car-card-land-cruiser-prado")).toBeVisible();

    await page.getByTestId("portal-cars-clear-search").click();
    await page.getByTestId("portal-cat-tab-luxury").click();
    await expect(page.getByTestId("portal-car-card-lx-600")).toBeVisible();

    // Check mobile 390x844 layout cleanly on landing page
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("landing-hero-showcase")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(badResponses).toEqual([]);
  });
});
