import { expect, test, type Page } from "@playwright/test";

const ADMIN_ROUTES = [
  "/",
  "/analytics",
  "/organization",
  "/crm",
  "/fleet",
  "/rentals",
  "/finance",
  "/workshop",
  "/procurement",
  "/hr",
  "/customer-desk",
  "/documents",
  "/automation",
  "/ai-agents",
  "/audit",
];

interface NetworkTracker {
  pageErrors: string[];
  consoleErrors: string[];
  failedRequests: string[];
  badResponses: string[];
}

function attachTrackers(page: Page): NetworkTracker {
  const tracker: NetworkTracker = {
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    badResponses: [],
  };

  page.on("pageerror", (err) => {
    tracker.pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      tracker.consoleErrors.push(msg.text());
    }
  });

  page.on("requestfailed", (req) => {
    const url = req.url();
    const errText = req.failure()?.errorText ?? "unknown";
    if (errText.includes("ERR_ABORTED")) return;
    tracker.failedRequests.push(`${req.method()} ${url} (${errText})`);
  });

  page.on("response", (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400 && !url.includes("favicon")) {
      tracker.badResponses.push(`${status} ${res.request().method()} ${url}`);
    }
  });

  return tracker;
}

function assertNoErrors(tracker: NetworkTracker, contextLabel: string) {
  expect(tracker.pageErrors, `${contextLabel}: pageerror`).toEqual([]);
  expect(tracker.consoleErrors, `${contextLabel}: console.error`).toEqual([]);
  expect(tracker.failedRequests, `${contextLabel}: failed network requests`).toEqual([]);
  expect(tracker.badResponses, `${contextLabel}: >=400 responses`).toEqual([]);
}

async function navigateSidebar(page: Page, route: string) {
  const link = page.locator(`a[href="#${route}"]`).first();
  await expect(link).toBeVisible({ timeout: 10_000 });
  await link.click();
}

async function loginAsDemo(page: Page, email: string, verifyToggle = false) {
  await page.goto("/#/admin/login", { waitUntil: "domcontentloaded" });
  const emailRow = page.locator("tr", { hasText: email }).first();
  await expect(emailRow).toBeVisible({ timeout: 20_000 });

  if (verifyToggle) {
    const pwdInput = page.locator("#admin-login-password");
    await pwdInput.fill("Group123!");
    await expect(pwdInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: /Show password/i }).click();
    await expect(pwdInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: /Hide password/i }).click();
    await expect(pwdInput).toHaveAttribute("type", "password");
  }

  await emailRow.click();
  await expect(page.locator('select[aria-label="Active Operating Company"]')).toBeVisible({
    timeout: 25_000,
  });
  await expect(page.locator("h1").first()).toBeVisible({ timeout: 25_000 });
}

test.describe("Release 2.3 Full Admin QA Sweep (All 5 Demo Roles)", () => {
  test("Group CEO (tariq.almaktoum@alnoor.ae) exercises shell controls, all 15 modules, tabs, drawers, and zero errors", async ({
    page,
  }) => {
    const tracker = attachTrackers(page);

    await loginAsDemo(page, "tariq.almaktoum@alnoor.ae", true);

    // 1. Toggle language EN -> AR (RTL) -> EN (LTR)
    const langBtn = page.getByRole("button", { name: /Switch interface to Arabic|Switch to Arabic|التبديل/i });
    await langBtn.click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByRole("button", { name: /Switch interface to English|Switch to English|التبديل/i }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

    // 2. Company & Branch switchers
    const companySelect = page.locator('select[aria-label="Active Operating Company"]');
    const companyOptions = await companySelect.locator("option").count();
    if (companyOptions > 1) {
      const secondVal = await companySelect.locator("option").nth(1).getAttribute("value");
      if (secondVal) await companySelect.selectOption(secondVal);
      await page.waitForTimeout(300);
      const firstVal = await companySelect.locator("option").nth(0).getAttribute("value");
      if (firstVal) await companySelect.selectOption(firstVal);
    }

    const branchSelect = page.locator('select[aria-label="Active Emirate Branch Scope"]');
    const branchOptions = await branchSelect.locator("option").count();
    if (branchOptions > 1) {
      const branchVal = await branchSelect.locator("option").nth(1).getAttribute("value");
      if (branchVal) await branchSelect.selectOption(branchVal);
      await page.waitForTimeout(250);
      await branchSelect.selectOption("");
    }

    // 3. Global Search (Ctrl+K)
    await page.getByRole("button", { name: /Global search/i }).click();
    const searchInput = page.locator('[aria-label="Global Enterprise Search"] input');
    await expect(searchInput).toBeVisible();
    await searchInput.fill("DXB");
    await page.waitForTimeout(450);
    await page.keyboard.press("Escape");
    await expect(searchInput).toBeHidden();

    // 4. Notification Bell
    const bellBtn = page.locator('button[aria-label*="Compliance and operations alerts"]');
    await bellBtn.click();
    const markAllBtn = page.getByRole("button", { name: /Mark all read/i });
    if (await markAllBtn.isVisible().catch(() => false)) {
      await markAllBtn.click();
    }
    await bellBtn.click();

    // 5. Sweep all 15 admin routes + key tabs & drawers via sidebar navigation
    for (const route of ADMIN_ROUTES) {
      await navigateSidebar(page, route);
      await expect(page.locator("h1").first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(300);

      if (route === "/rentals") {
        await page.getByRole("button", { name: /Available Cars|السيارات المتاحة/i }).click();
        await page.waitForTimeout(350);
        await page.getByRole("button", { name: /Rental Tracker|متابعة الإيجارات/i }).click();
        await page.waitForTimeout(350);
      } else if (route === "/ai-agents") {
        for (const tabLabel of [/Intelligence Suites/i, /ML Models/i, /Integrations/i, /Autonomous Agents/i]) {
          const btn = page.getByRole("button", { name: tabLabel });
          if (await btn.isVisible().catch(() => false)) {
            await btn.click();
            await page.waitForTimeout(250);
          }
        }
      } else if (route === "/audit") {
        for (const tabLabel of [/Security/i, /Admin/i, /Audit/i]) {
          const btn = page.getByRole("button", { name: tabLabel });
          if (await btn.isVisible().catch(() => false)) {
            await btn.click();
            await page.waitForTimeout(250);
          }
        }
      } else if (route === "/documents") {
        const viewBtn = page.getByRole("button", { name: /Inspect|معاينة/i }).first();
        if (await viewBtn.isVisible().catch(() => false)) {
          await viewBtn.click();
          await page.waitForTimeout(200);
          await page.keyboard.press("Escape");
        }
      }
    }

    assertNoErrors(tracker, "tariq.almaktoum@alnoor.ae");
  });

  const restrictedRoleEmails = [
    "nadia.hassan@alnoor.ae",
    "khalid.alnuaimi@alnoor.ae",
    "reem.almansoori@alnoor.ae",
    "omar.alketbi@alnoor.ae",
  ];

  for (const email of restrictedRoleEmails) {
    test(`${email} navigates all 15 modules cleanly with RBAC restriction banners and zero 4xx/5xx errors`, async ({
      page,
    }) => {
      const tracker = attachTrackers(page);

      await loginAsDemo(page, email);

      for (const route of ADMIN_ROUTES) {
        await navigateSidebar(page, route);
        const headingOrBanner = page
          .locator('h1, [data-testid="access-restricted-banner"]')
          .first();
        await expect(headingOrBanner).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(250);

        if (route === "/rentals") {
          const trackerBtn = page.getByRole("button", { name: /Rental Tracker|متابعة الإيجارات/i });
          if (await trackerBtn.isVisible().catch(() => false)) {
            await trackerBtn.click();
            await page.waitForTimeout(250);
          }
        } else if (route === "/ai-agents") {
          const intBtn = page.getByRole("button", { name: /Integrations/i });
          if (await intBtn.isVisible().catch(() => false)) {
            await intBtn.click();
            await page.waitForTimeout(250);
          }
        } else if (route === "/audit") {
          const secBtn = page.getByRole("button", { name: /Security/i });
          if (await secBtn.isVisible().catch(() => false)) {
            await secBtn.click();
            await page.waitForTimeout(250);
          }
          const adminBtn = page.getByRole("button", { name: /Admin/i });
          if (await adminBtn.isVisible().catch(() => false)) {
            await adminBtn.click();
            await page.waitForTimeout(250);
          }
        }
      }

      assertNoErrors(tracker, email);
    });
  }
});
