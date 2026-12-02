import type { Page } from "@playwright/test";
import { expect, openReview, rowOf, test, visible } from "./fixtures";

const heading = (page: Page, title: string) =>
	page.getByRole("heading", { level: 1, name: title });

/** Every text the page's live status regions show from now on, in order. */
async function recordStatuses(page: Page) {
	await page.evaluate(() => {
		const seen: string[] = [];
		const last = new WeakMap<Element, string>();
		const scan = () => {
			for (const el of document.querySelectorAll("[role=status]")) {
				const text = el.textContent?.trim() ?? "";
				if (text && last.get(el) !== text) seen.push(text);
				last.set(el, text);
			}
		};
		scan();
		seen.length = 0;
		new MutationObserver(scan).observe(document.body, {
			subtree: true,
			childList: true,
			characterData: true,
		});
		Object.assign(window, { statuses: seen });
	});
	return () =>
		page.evaluate(() => (window as unknown as { statuses: string[] }).statuses);
}

test("an edited field saves on its own and is still there after a reload", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Autosave Atelier" });
	await page.goto(`/documents/${r.id}`);
	const merchant = page.getByLabel("Merchant", { exact: true });
	await expect(merchant).toHaveValue(r.title);

	const statuses = await recordStatuses(page);
	const renamed = `${r.title} renamed`;
	await merchant.fill(renamed);
	await merchant.press("Tab");

	await expect
		.poll(async () =>
			(await statuses()).filter((s) => s === "Saving…" || s === "Saved"),
		)
		.toEqual(["Saving…", "Saved"]);
	await expect(heading(page, renamed)).toBeVisible();

	await page.reload();
	await expect(page.getByLabel("Merchant", { exact: true })).toHaveValue(
		renamed,
	);
	await expect(heading(page, renamed)).toBeVisible();
});

test("Approve stays disabled until the receipt has a date and a total", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Gatekeeper Goods" });
	await page.goto(`/documents/${r.id}`);
	const approve = page.getByRole("button", { name: "Approve", exact: true });
	await expect(approve).toBeEnabled();

	const total = page.getByLabel("Total", { exact: true });
	await total.fill("");
	await total.press("Tab");
	await expect(approve).toBeDisabled();
	await expect(
		page
			.getByRole("status")
			.filter({ hasText: "There is no total yet. Add it from the photo." }),
	).toBeVisible();

	await total.fill("108.25");
	await total.press("Tab");
	await expect(approve).toBeEnabled();

	const date = page.getByLabel("Date", { exact: true });
	await date.fill("");
	await date.press("Tab");
	await expect(approve).toBeDisabled();
	await expect(
		page
			.getByRole("status")
			.filter({ hasText: "There is no date yet. Add it from the photo." }),
	).toBeVisible();
});

test("approving without a deductible percent asks first", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({
		merchant: "Mileage Motors",
		category: "vehicle",
		deductiblePct: null,
	});
	await page.goto(`/documents/${r.id}`);
	await page.getByRole("button", { name: "Approve", exact: true }).click();

	const ask = page.getByRole("alert").filter({ hasText: "Approve anyway?" });
	await expect(ask).toContainText(
		"There is no deductible percent, so it adds nothing to your write-offs.",
	);
	await ask.getByRole("button", { name: "Approve anyway" }).click();
	const approved = page.getByRole("button", {
		name: "Approved",
		pressed: true,
	});
	await expect(approved).toBeVisible();

	await page.reload();
	await expect(approved).toBeVisible();
});

test("j and k move through the queue without a loading skeleton", async ({
	page,
	receipts,
	year,
}) => {
	const [first, middle, last] = await Promise.all(
		["03", "02", "01"].map((day) =>
			receipts.add({
				merchant: `Queue ${day}`,
				purchasedOn: `${year}-01-${day}`,
			}),
		),
	);
	const prefetched = Promise.all(
		[first, last].map((r) =>
			page.waitForResponse((res) =>
				res.url().endsWith(`/api/documents/${r?.id}`),
			),
		),
	);
	await page.goto(`/documents/${middle?.id}`);
	await expect(heading(page, middle?.title ?? "")).toBeVisible();
	await prefetched;

	await page.evaluate(() => {
		const skeleton = '[role=status][aria-label="Loading receipt"]';
		const w = window as unknown as { sawSkeleton: boolean };
		w.sawSkeleton = false;
		new MutationObserver(() => {
			if (document.querySelector(skeleton)) w.sawSkeleton = true;
		}).observe(document.body, { subtree: true, childList: true });
	});

	await page.keyboard.press("j");
	await expect(heading(page, last?.title ?? "")).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/documents/${last?.id}`));
	await page.keyboard.press("k");
	await expect(heading(page, middle?.title ?? "")).toBeVisible();
	await page.keyboard.press("k");
	await expect(heading(page, first?.title ?? "")).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/documents/${first?.id}`));

	const sawSkeleton = await page.evaluate(
		() => (window as unknown as { sawSkeleton: boolean }).sawSkeleton,
	);
	expect(sawSkeleton, "a loading skeleton showed between receipts").toBe(false);
});

test("a receipt that needs review says why", async ({ page, receipts }) => {
	const r = await receipts.add({
		merchant: "Mismatch Mart",
		needsReview: true,
	});
	await page.goto("/?filter=needs_review");
	await expect(
		page.getByRole("button", { name: /^Needs review \d+$/ }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(
		visible(rowOf(page, r.title).getByText("Needs review", { exact: true })),
	).toBeVisible();
	await openReview(page, r.title);

	await expect(page.getByText("Needs review", { exact: true })).toBeVisible();
	await expect(
		page.getByRole("status").filter({
			hasText:
				"Subtotal, tax and tip add up to $108.25, not the $120.00 total.",
		}),
	).toBeVisible();
});

test("deleting from the review page moves to the next receipt without asking for the deleted one", async ({
	page,
	receipts,
	year,
}) => {
	const [, middle, last] = await Promise.all(
		["03", "02", "01"].map((day) =>
			receipts.add({
				merchant: `Delete Next ${day}`,
				purchasedOn: `${year}-02-${day}`,
			}),
		),
	);
	await page.goto(`/documents/${middle?.id}`);
	await expect(heading(page, middle?.title ?? "")).toBeVisible();

	await page.getByRole("button", { name: "More actions" }).click();
	await page.getByRole("menuitem", { name: "Delete receipt" }).click();
	const dialog = page.getByRole("dialog", { name: "Delete this receipt?" });
	await dialog.getByRole("button", { name: "Delete receipt" }).click();

	// The fixture fails the test on any 404, so asking for the deleted receipt again fails it.
	await expect(heading(page, last?.title ?? "")).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/documents/${last?.id}`));
	await page.goto("/");
	await expect(rowOf(page, middle?.title ?? "")).toHaveCount(0);
});
