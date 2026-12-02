import { expect, isWide, test } from "./fixtures";

test("j, k, Enter and Esc move through the list and in and out of review", async ({
	page,
	receipts,
}) => {
	test.skip(!isWide(page), "the preview panel shows only on wide screens");
	const [a] = await Promise.all([
		receipts.add({ merchant: "Keys Alpha" }),
		receipts.add({ merchant: "Keys Beta" }),
	]);
	await page.goto(`/?selected=${a.id}`);
	const preview = page.getByRole("complementary", { name: "Receipt details" });
	await expect(preview.getByRole("heading", { name: a.title })).toBeVisible();

	await page.keyboard.press("j");
	await expect(page).not.toHaveURL(new RegExp(`[?&]selected=${a.id}`));
	await page.keyboard.press("k");
	await expect(page).toHaveURL(new RegExp(`[?&]selected=${a.id}`));

	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(new RegExp(`/documents/${a.id}`));
	await expect(
		page.getByRole("heading", { level: 1, name: a.title }),
	).toBeVisible();

	// The first Esc leaves a field, the second goes back to the list.
	await page.getByLabel("Merchant").focus();
	await page.keyboard.press("Escape");
	await expect(page).toHaveURL(new RegExp(`/documents/${a.id}`));
	await page.keyboard.press("Escape");
	await expect(page).toHaveURL(new RegExp(`/\\?.*selected=${a.id}`));
	await expect(preview.getByRole("heading", { name: a.title })).toBeVisible();
});

test("? lists the keyboard shortcuts", async ({ page }) => {
	await page.goto("/");
	await page.keyboard.press("?");
	const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText("Approve");
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
});
