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
});
