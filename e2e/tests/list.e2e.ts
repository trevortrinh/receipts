import { expect, isWide, openReview, rowOf, test, visible } from "./fixtures";

test("each row shows its photo thumbnail", async ({ page, receipts }) => {
	const [a, b] = await Promise.all([
		receipts.add({ merchant: "Thumb Cafe" }),
		receipts.add({ merchant: "Thumb Diner" }),
	]);
	await page.goto("/");
	for (const r of [a, b]) {
		const thumb = visible(rowOf(page, r.title).locator("img"));
		await thumb.scrollIntoViewIfNeeded();
		await expect(thumb).toHaveAttribute(
			"src",
			new RegExp(`/api/documents/${r.id}/thumb\\?w=\\d+$`),
		);
		await expect
			.poll(() =>
				thumb.evaluate((img: HTMLImageElement) =>
					img.complete ? img.naturalWidth : 0,
				),
			)
			.toBeGreaterThan(0);
	}
});

test("status chips filter the list, keep the filter in the URL, and survive Back", async ({
	page,
	receipts,
}) => {
	const [done, todo] = await Promise.all([
		receipts.add({ merchant: "Chip Approved", approve: true }),
		receipts.add({ merchant: "Chip Ready" }),
	]);
	await page.goto("/");
	await expect(rowOf(page, todo.title)).toBeVisible();

	const approvedChip = page.getByRole("button", { name: /^Approved \d+$/ });
	await approvedChip.click();
	await expect(page).toHaveURL(/[?&]filter=approved\b/);
	await expect(approvedChip).toHaveAttribute("aria-pressed", "true");
	await expect(rowOf(page, done.title)).toBeVisible();
	await expect(rowOf(page, todo.title)).toHaveCount(0);

	await openReview(page, done.title);
	await expect(page).toHaveURL(new RegExp(`/documents/${done.id}`));
	await page.goBack();

	await expect(page).toHaveURL(/[?&]filter=approved\b/);
	await expect(approvedChip).toHaveAttribute("aria-pressed", "true");
	await expect(rowOf(page, done.title)).toBeVisible();
	await expect(rowOf(page, todo.title)).toHaveCount(0);
});

test("status pills keep their colour when the filter changes", async ({
	page,
	receipts,
}) => {
	const [done] = await Promise.all([
		receipts.add({ merchant: "Pill Approved", approve: true }),
		receipts.add({ merchant: "Pill Ready" }),
	]);
	await page.goto("/");
	await expect(rowOf(page, done.title)).toBeVisible();

	// The colour of each visible "Approved" pill in the table, every frame from
	// before the click until well after the filtered list renders.
	const sampling = page.evaluate(async () => {
		const colours: string[] = [];
		const pills = () =>
			[...document.querySelectorAll("tbody *")].filter(
				(el) =>
					el.textContent?.trim() === "Approved" &&
					el.getClientRects().length > 0 &&
					getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
			);
		let after = 0;
		for (let frame = 0; frame < 600 && after < 30; frame++) {
			await new Promise(requestAnimationFrame);
			if (location.search.includes("filter=approved")) after++;
			for (const pill of pills())
				colours.push(getComputedStyle(pill).backgroundColor);
		}
		return { colours, after };
	});
	await page.getByRole("button", { name: /^Approved \d+$/ }).click();
	const { colours, after } = await sampling;

	expect(after, "frames sampled after the switch").toBe(30);
	expect(
		new Set(colours).size,
		`pill colours seen: ${[...new Set(colours)]}`,
	).toBe(1);
});

test("the preview panel shows the receipt picked in the list", async ({
	page,
	receipts,
}) => {
	test.skip(!isWide(page), "the preview panel shows only on wide screens");
	const [shown, r] = await Promise.all([
		receipts.add({ merchant: "Preview Parlour" }),
		receipts.add({ merchant: "Preview Pantry", total: "42.10" }),
	]);
	await page.goto(`/?selected=${shown.id}`);
	const preview = page.getByRole("complementary", { name: "Receipt details" });
	await expect(
		preview.getByRole("heading", { name: shown.title }),
	).toBeVisible();

	await rowOf(page, r.title).getByRole("link").click();
	await expect(preview.getByRole("heading", { name: r.title })).toBeVisible();
	await expect(preview).toContainText("$42.10");
	await expect(page).toHaveURL(new RegExp(`[?&]selected=${r.id}`));
	await expect(
		preview.getByRole("link", { name: `Open ${r.title} for review` }),
	).toBeVisible();
});

test("on a phone each row reads in two lines and the page never scrolls sideways", async ({
	page,
	receipts,
}) => {
	test.skip(isWide(page), "the two-line row is the phone layout");
	const r = await receipts.add({ merchant: "Phone Provisions" });
	await page.goto("/");
	const row = rowOf(page, r.title);
	await expect(row).toBeVisible();

	const title = visible(row.getByText(r.title));
	const amount = visible(row.getByText("$108.25"));
	const date = visible(row.getByText("Mar 14"));
	const status = visible(row.getByText("Ready", { exact: true }));
	for (const part of [title, amount, date, status])
		await expect(part).toBeVisible();

	const top = async (l: typeof title) => (await l.boundingBox())?.y ?? 0;
	expect(await top(amount)).toBeLessThan(await top(date));
	expect(await top(title)).toBeLessThan(await top(status));

	const widths = await page.evaluate(() => ({
		document: document.documentElement.scrollWidth,
		viewport: window.innerWidth,
	}));
	expect(widths.document).toBe(widths.viewport);
});

test("deleting from the preview menu asks first, then the receipt is gone", async ({
	page,
	receipts,
	pageErrors,
	year,
}) => {
	test.skip(!isWide(page), "the preview panel shows only on wide screens");
	// An old date keeps it from being the receipt another test's list previews by default.
	const r = await receipts.add({
		merchant: "Delete Depot",
		purchasedOn: `${year}-06-01`,
	});
	await page.goto(`/?selected=${r.id}`);
	const preview = page.getByRole("complementary", { name: "Receipt details" });
	await expect(preview.getByRole("heading", { name: r.title })).toBeVisible();

	await preview.getByRole("button", { name: "More actions" }).click();
	await page.getByRole("menuitem", { name: "Delete receipt" }).click();
	const dialog = page.getByRole("dialog", { name: "Delete this receipt?" });
	await expect(dialog).toContainText(r.title);
	await dialog.getByRole("button", { name: "Delete receipt" }).click();

	await expect(dialog).toBeHidden();
	await expect(rowOf(page, r.title)).toHaveCount(0);
	await expect(page.getByText(`Deleted ${r.title}`)).toBeVisible();

	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Receipts", exact: true }),
	).toBeVisible();
	await expect(rowOf(page, r.title)).toHaveCount(0);
	// Deleting must not ask for the receipt again. Only opening it on purpose
	// may 404, and the browser logs that.
	pageErrors.allow(new RegExp(`404 .*/api/documents/${r.id}\\)$`));
	await page.goto(`/documents/${r.id}`);
	await expect(page.getByRole("alert")).toHaveText(
		"Could not load this receipt: This receipt no longer exists.",
	);
});

test("the preview drops a check once the receipt is fixed", async ({
	page,
	receipts,
	year,
}) => {
	test.skip(!isWide(page), "the preview panel shows only on wide screens");
	const r = await receipts.add({
		merchant: "Fixed Figures",
		purchasedOn: `${year}-04-01`,
		needsReview: true,
	});
	await page.goto(`/?selected=${r.id}`);
	const preview = page.getByRole("complementary", { name: "Receipt details" });
	await expect(preview).toContainText(
		"Subtotal, tax and tip add up to $108.25, not the $120.00 total.",
	);

	await page.goto(`/documents/${r.id}`);
	const total = page.getByLabel("Total", { exact: true });
	await total.fill("108.25");
	await total.press("Tab");
	await expect(page.getByRole("status").getByText("Saved")).toBeVisible();

	await page.goto(`/?selected=${r.id}`);
	await expect(preview.getByRole("heading", { name: r.title })).toBeVisible();
	await expect(preview).toContainText("$108.25");
	await expect(preview).not.toContainText("add up");
});
