import type { Page } from "@playwright/test";
import pg from "pg";
import { expect, test } from "./fixtures";

const heading = (page: Page, title: string) =>
	page.getByRole("heading", { level: 1, name: title });

const serverReceipt = async (page: Page, id: string) =>
	(await (await page.request.get(`/api/documents/${id}`)).json()).receipt;

test("an edit made offline saves on its own once the connection is back", async ({
	page,
	context,
	receipts,
	pageErrors,
}) => {
	pageErrors.allow(/ERR_INTERNET_DISCONNECTED/);
	const r = await receipts.add({ merchant: "Offline Outfitters" });
	await page.goto(`/documents/${r.id}`);
	await expect(heading(page, r.title)).toBeVisible();

	await context.setOffline(true);
	const merchant = page.getByLabel("Merchant", { exact: true });
	const renamed = `${r.title} renamed`;
	await merchant.fill(renamed);
	await merchant.press("Tab");
	const notice = page
		.getByRole("alert")
		.filter({ hasText: "Your last change was not saved." });
	await expect(notice).toBeVisible();
	await expect(notice).not.toContainText("Failed to fetch");
	await expect(notice).toContainText(
		"It saves again when your connection comes back.",
	);

	await context.setOffline(false);
	await expect(notice).toBeHidden();
	await expect(page.getByRole("status").getByText("Saved")).toBeVisible();
	expect((await serverReceipt(page, r.id)).merchant).toBe(renamed);
});

test("leaving with an edit not yet saved asks first", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Unload Union" });
	await page.goto(`/documents/${r.id}`);
	await expect(heading(page, r.title)).toBeVisible();
	await page.getByLabel("Merchant", { exact: true }).fill("Still typing");

	const asked = page.waitForEvent("dialog");
	await page.close({ runBeforeUnload: true });
	const dialog = await asked;
	expect(dialog.type()).toBe("beforeunload");
	await dialog.dismiss();
});

test("a deductible share that is not a whole number from 0 to 100 says so and keeps the saved one", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({
		merchant: "Share Shack",
		deductiblePct: 50,
	});
	await page.goto(`/documents/${r.id}`);
	const pct = page.locator("#deductiblePct");
	await expect(pct).toHaveValue("50");

	for (const junk of ["abc", "150", "33.333"]) {
		await pct.fill(junk);
		await expect(pct).toHaveAttribute("aria-invalid", "true");
		await expect(
			page.getByText("Enter a whole number from 0 to 100."),
		).toBeVisible();
		await pct.press("Tab");
		await expect(pct).toHaveValue("50");
		await expect(
			page.getByText("Enter a whole number from 0 to 100."),
		).toBeVisible();
	}
	expect((await serverReceipt(page, r.id)).deductiblePct).toBe(50);

	await pct.fill("20");
	await expect(pct).not.toHaveAttribute("aria-invalid");
	await pct.press("Tab");
	await expect
		.poll(async () => (await serverReceipt(page, r.id)).deductiblePct)
		.toBe(20);
});

test("a receipt id that does not exist is asked for once", async ({
	page,
	pageErrors,
}) => {
	const id = "00000000-0000-4000-8000-000000000000";
	pageErrors.allow(new RegExp(`404 .*/api/documents/${id}\\)$`));
	let asked = 0;
	page.on("request", (req) => {
		if (new URL(req.url()).pathname === `/api/documents/${id}`) asked++;
	});
	await page.goto(`/documents/${id}`);
	await expect(page.getByRole("alert")).toHaveText(
		"Could not load this receipt: This receipt no longer exists.",
	);
	// A retry would follow after about a second.
	await page.waitForTimeout(2_500);
	expect(asked).toBe(1);
});

test("a receipt saved in another tab shows up when this tab is focused again", async ({
	page,
	context,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Twin Tabs" });
	const other = await context.newPage();
	await page.goto(`/documents/${r.id}`);
	await other.goto(`/documents/${r.id}`);
	await expect(heading(page, r.title)).toBeVisible();
	await expect(heading(other, r.title)).toBeVisible();

	const renamed = `${r.title} elsewhere`;
	const merchant = other.getByLabel("Merchant", { exact: true });
	await merchant.fill(renamed);
	await merchant.press("Tab");
	await expect(other.getByRole("status").getByText("Saved")).toBeVisible();

	// Being typed in here, so the focus refetch must leave it alone.
	// Past the two-second staleTime, as when someone comes back to this window.
	await page.waitForTimeout(2_500);
	const tax = page.getByLabel("Tax", { exact: true });
	await tax.fill("9.99");
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.getByLabel("Merchant", { exact: true })).toHaveValue(
		renamed,
	);
	await expect(tax).toHaveValue("9.99");
});

test("an unknown address shows the app around one sentence and a way back", async ({
	page,
	pageErrors,
}) => {
	pageErrors.allow(/404/);
	await page.goto("/no-such-page");
	await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
	await expect(
		page.getByText("There is no page at this address."),
	).toBeVisible();
	await page.getByRole("link", { name: "Go to receipts" }).click();
	await expect(
		page.getByRole("heading", { name: "Receipts", exact: true }),
	).toBeVisible();
});

test("the year is part of the page heading on Write-offs and Insights", async ({
	page,
}) => {
	const year = String(new Date().getFullYear());
	await page.goto("/report");
	await expect(
		page.getByRole("heading", { level: 1, name: `Write-offs in ${year}` }),
	).toBeVisible();
	await page.goto("/insights");
	await expect(
		page.getByRole("heading", { level: 1, name: `Insights for ${year}` }),
	).toBeVisible();
});

test("a failed read says why in plain sentences", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Blurry Bistro" });
	const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
	await db.connect();
	try {
		await db.query(
			`update extraction_runs set status = 'failed', error = $2 where "documentId" = $1`,
			[r.id, "The file is not a readable image."],
		);
	} finally {
		await db.end();
	}
	await page.goto(`/documents/${r.id}`);
	await expect(
		page.getByText(
			"Could not read this photo. The file is not a readable image. Fill in the fields from the photo, or read it again.",
		),
	).toBeVisible();
});
