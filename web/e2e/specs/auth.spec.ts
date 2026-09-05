/**
 * Auth and role tests -- HIGH tier.
 *
 * Admin access to /system, /config, /logs; viewer access denied
 * markers (via i18n heading, not a data-testid we don't own);
 * viewer nav restrictions; all-routes smoke.
 */

import { test, expect, type FrigateApp } from "../fixtures/frigate-test";
import { systemTab } from "../helpers/system-tabs";
import { adminProfile, viewerProfile } from "../fixtures/mock-data/profile";

test.describe("Auth — admin access @high", () => {
  test("admin /system renders general tab", async ({ frigateApp }) => {
    await frigateApp.goto("/system");
    await expect(systemTab(frigateApp, "general")).toBeVisible({
      timeout: 15_000,
    });
  });

  test("admin /config renders Monaco editor", async ({ frigateApp }) => {
    await frigateApp.goto("/config");
    await expect(
      frigateApp.page
        .locator(".monaco-editor, [data-keybinding-context]")
        .first(),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("admin /logs renders frigate tab", async ({ frigateApp }) => {
    await frigateApp.goto("/logs");
    await expect(systemTab(frigateApp, "frigate")).toBeVisible({
      timeout: 5_000,
    });
  });
});

test.describe("Auth — viewer restrictions @high", () => {
  for (const path of ["/system", "/config", "/logs"]) {
    test(`viewer on ${path} sees AccessDenied`, async ({ frigateApp }) => {
      await frigateApp.installDefaults({ profile: viewerProfile() });
      await frigateApp.page.goto(path);
      await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });
      await expect(
        frigateApp.page.getByRole("heading", {
          level: 2,
          name: /access denied/i,
        }),
      ).toBeVisible({ timeout: 10_000 });
    });
  }

  test("viewer sees cameras on /", async ({ frigateApp }) => {
    await frigateApp.installDefaults({ profile: viewerProfile() });
    await frigateApp.page.goto("/");
    await expect(
      frigateApp.page.locator("[data-camera='front_door']"),
    ).toBeVisible({ timeout: 10_000 });
  });

  test("viewer sees severity tabs on /review", async ({ frigateApp }) => {
    await frigateApp.installDefaults({ profile: viewerProfile() });
    await frigateApp.page.goto("/review");
    await expect(frigateApp.page.getByLabel("Alerts")).toBeVisible({
      timeout: 10_000,
    });
  });

  test("viewer can access all non-admin routes without AccessDenied", async ({
    frigateApp,
  }) => {
    await frigateApp.installDefaults({ profile: viewerProfile() });
    const routes = ["/", "/review", "/explore", "/export", "/settings"];
    for (const route of routes) {
      await frigateApp.page.goto(route);
      await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });
      await expect(
        frigateApp.page.getByRole("heading", {
          level: 2,
          name: /access denied/i,
        }),
      ).toHaveCount(0);
    }
  });
});

test.describe("Auth — viewer nav restrictions (desktop) @high", () => {
  test.skip(({ frigateApp }) => frigateApp.isMobile, "Sidebar only on desktop");

  test("viewer sidebar hides admin routes", async ({ frigateApp }) => {
    await frigateApp.installDefaults({ profile: viewerProfile() });
    await frigateApp.page.goto("/");
    await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });
    for (const href of ["/system", "/config", "/logs"]) {
      await expect(
        frigateApp.page.locator(`aside a[href='${href}']`),
      ).toHaveCount(0);
    }
  });
});

test.describe("Auth — all routes smoke @high @mobile", () => {
  test("every common route renders #pageRoot", async ({ frigateApp }) => {
    for (const route of ["/", "/review", "/explore", "/export", "/settings"]) {
      await frigateApp.goto(route);
      await expect(frigateApp.page.locator("#pageRoot")).toBeVisible({
        timeout: 10_000,
      });
    }
  });
});

test.describe("Auth: login redirect @high", () => {
  // 401 on /profile is how the app learns that a login is required
  test.use({ expectedErrors: [/401/] });

  async function requireLogin(frigateApp: FrigateApp) {
    let loggedIn = false;
    await frigateApp.page.route("**/api/profile", (route) =>
      loggedIn
        ? route.fulfill({ json: adminProfile() })
        : route.fulfill({ status: 401, body: "" }),
    );
    await frigateApp.page.route("**/api/login", (route) => {
      loggedIn = true;
      return route.fulfill({ json: {} });
    });
    await frigateApp.page.route("**/api/auth/first_time_login", (route) =>
      route.fulfill({ json: { admin_first_time_login: false } }),
    );
  }

  async function logIn(frigateApp: FrigateApp) {
    await frigateApp.page.getByLabel("Username").fill("admin");
    await frigateApp.page.getByLabel("Password").fill("password");
    await frigateApp.page.getByRole("button", { name: "Login" }).click();
  }

  test("returns to the requested url after logging in", async ({
    frigateApp,
  }) => {
    await requireLogin(frigateApp);
    await frigateApp.page.goto("/explore?labels=person");
    await expect(frigateApp.page).toHaveURL(
      `/login?redirect=${encodeURIComponent("/explore?labels=person")}`,
    );

    await logIn(frigateApp);
    await expect(frigateApp.page).toHaveURL("/explore?labels=person");
    await expect(frigateApp.page.locator("#pageRoot")).toBeVisible({
      timeout: 10_000,
    });
  });

  test("goes home after logging in from the home page", async ({
    frigateApp,
  }) => {
    await requireLogin(frigateApp);
    await frigateApp.page.goto("/");
    await expect(frigateApp.page).toHaveURL("/login");

    await logIn(frigateApp);
    await expect(frigateApp.page).toHaveURL("/");
  });

  for (const target of ["https://example.com/", "//example.com/"]) {
    test(`ignores a redirect to another site (${target})`, async ({
      frigateApp,
    }) => {
      await requireLogin(frigateApp);
      await frigateApp.page.goto(
        `/login?redirect=${encodeURIComponent(target)}`,
      );

      await logIn(frigateApp);
      await expect(frigateApp.page).toHaveURL("/");
    });
  }
});

test.describe("Auth: backend startup vs genuine auth failure @high", () => {
  // Backend-unreachable responses (500/502) and a real 401 both surface as
  // browser-level "failed to load resource" console errors and, for the
  // 5xx cases, as same-origin 5xx request errors that the shared error
  // collector would otherwise flag. Both are deliberately triggered here.
  //
  // Uses a single alternation regex so test.use() receives a 1-element
  // array -- see the identical note in error-collector.spec.ts: Playwright's
  // isFixtureTuple() can misinterpret a multi-element array passed here as
  // a [defaultValue, options] fixture tuple.
  test.use({
    expectedErrors: [
      /50[02].*\/api\/(profile|config)(\?|$)|Failed to load resource: the server responded with a status of (500|502|401)/,
    ],
  });

  // While the Python backend is down, nginx answers /api/profile and
  // /api/config with 500: the auth_request subrequest gets a 502 from the
  // dead upstream and nginx turns that into a 500 for the client. The 502
  // case covers a plain gateway error.
  const STATUS_TEXT: Record<number, string> = {
    500: "Internal Server Error",
    502: "Bad Gateway",
  };

  for (const status of [500, 502]) {
    test(`shows a starting-up message while the backend answers ${status}, then renders once it responds`, async ({
      page,
      frigateApp: _frigateApp,
    }) => {
      // SWR's own default error-retry backoff is exponential with jitter
      // (roughly 5-15s for the first retry), so this test has to tolerate a
      // slow real retry landing well after the initial request -- give it
      // more headroom than the default per-test timeout.
      test.setTimeout(60_000);

      // installDefaults() has already registered success routes for /profile
      // and /api/config. Routes registered later take precedence (see
      // ApiMocker's routing-order comments), so these overrides win first and
      // fall through to the default success handlers via route.fallback()
      // once the simulated outage is over. Failure is keyed off elapsed time
      // (rather than a fixed attempt count) because SWR/Chromium can issue an
      // extra near-immediate revalidation right after load (observed to be a
      // reconnect-event artifact of the test environment, not a real retry
      // cadence) in addition to its normal backoff -- an attempt-count-based
      // mock would let that early retry "succeed" before the test can ever
      // observe the starting-up message.
      const t0 = Date.now();
      const BACKEND_READY_AFTER_MS = 1_500;
      await page.route("**/profile", (route) => {
        if (Date.now() - t0 < BACKEND_READY_AFTER_MS) {
          return route.fulfill({ status, body: STATUS_TEXT[status] });
        }
        return route.fallback();
      });

      await page.route("**/api/config", (route) => {
        if (route.request().method() !== "GET") {
          return route.fallback();
        }
        if (Date.now() - t0 < BACKEND_READY_AFTER_MS) {
          return route.fulfill({ status, body: STATUS_TEXT[status] });
        }
        return route.fallback();
      });

      await page.goto("/");

      // During the failure window: the reassuring starting-up message, not a
      // bare spinner and not a login-required redirect.
      await expect(page.getByText("Frigate is starting up")).toBeVisible({
        timeout: 5_000,
      });
      await expect(page).not.toHaveURL(/\/login/);

      // SWR's built-in retry drives the next attempt, which succeeds once the
      // simulated outage is over. The dashboard should render normally,
      // proving this doesn't get stuck in the starting-up state forever.
      await expect(page.locator("[data-camera='front_door']")).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText("Frigate is starting up")).toHaveCount(0);
    });
  }

  test("a genuine 401 on /profile shows the login flow, not the starting-up message", async ({
    page,
    frigateApp: _frigateApp,
  }) => {
    await page.route("**/profile", (route) =>
      route.fulfill({
        status: 401,
        json: { message: "Unauthorized" },
      }),
    );

    await page.goto("/");

    // A clean 401 is a real "you need to log in" case: it must redirect to
    // the login page, and must NEVER be shown as "starting up".
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
    await expect(page.getByText("Frigate is starting up")).toHaveCount(0);
  });
});
