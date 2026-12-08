import { expect, test } from "@playwright/test";

test.describe("Release 2.5 Visual & Platform E2E", () => {
  test("Part 1: Every /cars/ asset returns HTTP 200 and zero cards show SVG fallback", async ({ page }) => {
    const carAssetFailures: string[] = [];
    const carAssetStatuses: Array<{ url: string; status: number }> = [];

    page.on("response", (res) => {
      const url = res.url();
      if (url.includes("/cars/") && !url.includes("CREDITS")) {
        carAssetStatuses.push({ url, status: res.status() });
        if (res.status() !== 200) {
          carAssetFailures.push(`${res.status()} ${url}`);
        }
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("landing-hero-showcase")).toBeVisible();

    // Check hero image loaded across Luxury / SUV / Economy
    for (const tab of ["hero-tab-luxury", "hero-tab-suv", "hero-tab-economy"]) {
      await page.getByTestId(tab).click();
      await page.waitForFunction(() => {
        const img = document.querySelector('[data-testid="landing-hero-stage"] img') as HTMLImageElement | null;
        return Boolean(img && img.complete && img.naturalWidth > 0);
      });
    }

    // Visit Customer Portal Cars and scroll all cards into view so eager/lazy images load
    await page.goto("/#/customer/login", { waitUntil: "networkidle" });
    await page.getByPlaceholder("guest@example.ae").fill("layla.demo@example.ae");
    await page.getByRole("button", { name: /Continue to Customer Portal/i }).click();
    await page.waitForURL(/#\/portal/);

    await page.goto("/#/portal/cars", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid^="portal-car-card-"]').first()).toBeVisible();

    // Scroll down progressively so any lazy images load cleanly
    const totalHeight = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y <= totalHeight; y += 500) {
      await page.evaluate((pos) => window.scrollTo(0, pos), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));

    // Wait until every /cars/ <img> inside portal cards finishes loading cleanly
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll('[data-testid^="portal-car-card-"] img[src*="/cars/"]')) as HTMLImageElement[];
      return imgs.length >= 10 && imgs.every((img) => img.complete && img.naturalWidth > 0);
    });

    const fallbackViolations = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid^="portal-car-card-"]'));
      const bad: string[] = [];
      for (const card of cards) {
        const img = card.querySelector('img[src*="/cars/"]') as HTMLImageElement | null;
        const svg = card.querySelector('svg[role="img"]') as SVGElement | null;
        if (!img || !img.complete || img.naturalWidth === 0) {
          bad.push(`${card.getAttribute("data-testid")}: missing or broken <img>`);
        }
        if (svg) {
          const op = parseFloat(window.getComputedStyle(svg).opacity || "0");
          if (op > 0.25) {
            bad.push(`${card.getAttribute("data-testid")}: fallback <svg> visible (opacity=${op})`);
          }
        }
      }
      return bad;
    });

    expect(carAssetStatuses.length).toBeGreaterThan(5);
    expect(carAssetFailures).toEqual([]);
    expect(fallbackViolations).toEqual([]);
  });

  test("Part 2: Simplified landing header, inline customer sign-in & click-any-car selection", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // No top-bar Customers button and no two giant Admin/Customers cards
    const header = page.locator("header");
    await expect(header.getByRole("button", { name: /Admin/i })).toBeVisible();
    await expect(header.getByRole("button", { name: /Customers/i })).toHaveCount(0);
    await expect(page.getByText(/Browse Rental Booking/i)).toHaveCount(0);

    // Inline customer sign-in card present below search strip
    const inlineCard = page.getByTestId("landing-inline-customer-signin");
    await expect(inlineCard).toBeVisible();

    // Clicking Hero "Rent this car" selects the current hero car into the inline card
    await page.getByTestId("hero-rent-cta").click();
    await expect(page.getByTestId("inline-signin-selection-preview")).toContainText(/2025 Lexus LX 600/i);

    await page.getByPlaceholder("guest@example.ae").fill("layla.demo@example.ae");
    await page.getByTestId("inline-customer-submit").click();
    await page.waitForURL(/#\/portal\/cars\?car=lx-600/);
    await expect(page.getByRole("heading", { name: /2025 Lexus LX 600/i })).toBeVisible();
  });

  test("Part 3: Customer Home renders shared Hero showcase instead of spend chart and Rent this car opens drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Fresh guest session with 0 rentals
    await page.getByPlaceholder("guest@example.ae").fill("fresh.guest@example.ae");
    await page.getByTestId("inline-customer-submit").click();
    await page.waitForURL(/#\/portal/);

    await expect(page.getByTestId("portal-home-hero-showcase")).toBeVisible();
    await expect(page.getByText(/6-Month UAE Mobility Spend/i)).toHaveCount(0);
    await expect(page.getByTestId("portal-spend-summary-line")).toHaveCount(0);

    // Switch tab -> SUV and swipe Next, then click Rent this car
    await page.getByTestId("hero-tab-suv").click();
    await expect(page.getByTestId("hero-car-title")).toContainText(/Land Cruiser 300 VXR/i);
    await page.getByTestId("hero-next-btn").click();
    await expect(page.getByTestId("hero-car-title")).not.toContainText(/Land Cruiser 300 VXR/i);

    await page.getByTestId("hero-rent-cta").click();
    await page.waitForURL(/#\/portal\/cars\?car=/);
    await expect(page.getByText(/90-Day Availability Calendar/i).or(page.getByRole("button", { name: /Send enquiry/i })).first()).toBeVisible();
  });

  test("Part 4: Hero Photo-Tilt stage loads hero cutout on desktop and mobile even on repeat visits", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?hero=photo", { waitUntil: "networkidle" });
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-testid="landing-hero-stage"] img') as HTMLImageElement | null;
      return Boolean(img && img.complete && img.naturalWidth > 0 && window.getComputedStyle(img).opacity === "1");
    });

    // Resize / reload on mobile viewport with cached HTTP image
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?hero=photo", { waitUntil: "networkidle" });
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-testid="landing-hero-stage"] img') as HTMLImageElement | null;
      return Boolean(img && img.complete && img.naturalWidth > 0 && window.getComputedStyle(img).opacity === "1");
    });
  });
});
