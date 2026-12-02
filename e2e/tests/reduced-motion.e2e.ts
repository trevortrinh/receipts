import { expect, openReview, test } from "./fixtures";

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("with reduced motion every page renders without errors", async ({
	page,
	receipts,
}) => {
	const r = await receipts.add({ merchant: "Still Studio" });
	await page.goto("/");
	expect(
		await page.evaluate(
			() => matchMedia("(prefers-reduced-motion: reduce)").matches,
		),
	).toBe(true);
	await openReview(page, r.title);
	await expect(page.getByLabel("Merchant", { exact: true })).toHaveValue(
		r.title,
	);

	await page.getByRole("link", { name: "Write-offs" }).click();
	await expect(page.getByRole("combobox", { name: "Tax year" })).toBeVisible();
	await page.getByRole("link", { name: "Insights" }).click();
	await expect(page).toHaveURL(/\/insights$/);
	await expect(page.getByRole("main")).not.toBeEmpty();
});
