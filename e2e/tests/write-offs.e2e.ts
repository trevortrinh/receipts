import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

test("write-offs count approved receipts only, point to the rest, and export a CSV", async ({
	page,
	receipts,
	year,
}) => {
	// Supplies at 100% of $108.25 and at 50% of $40.00, plus one not approved.
	await Promise.all([
		receipts.add({
			merchant: "Full Share",
			purchasedOn: `${year}-05-01`,
			deductiblePct: 100,
			approve: true,
		}),
		receipts.add({
			merchant: "Half Share",
			purchasedOn: `${year}-05-02`,
			total: "40.00",
			deductiblePct: 50,
			approve: true,
		}),
		receipts.add({ merchant: "Waiting", purchasedOn: `${year}-05-03` }),
	]);

	await page.goto("/report");
	await page.getByRole("combobox", { name: "Tax year" }).click();
	await page.getByRole("option", { name: String(year), exact: true }).click();

	await expect(
		page.getByText("$128.25", { exact: true }).first(),
	).toBeVisible();
	await expect(
		page.getByRole("row").filter({ hasText: /^Total/ }),
	).toContainText(/\$148\.25\s*\$128\.25$/);
	await expect(
		page.getByText("From $148.25 spent on 2 approved receipts."),
	).toBeVisible();
	await expect(
		page.getByText(
			"1 receipt isn't counted yet. It's waiting for your review.",
		),
	).toBeVisible();

	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Export CSV" }).click();
	const csv = await download;
	expect(csv.suggestedFilename()).toBe(`write-offs-${year}.csv`);
	expect((await readFile(await csv.path(), "utf8")).split("\r\n")).toEqual([
		"Year,Currency,Category,Receipts,Spent,Deductible share,Write-off",
		`${year},USD,Supplies,2,148.25,87%,128.25`,
		`${year},USD,Total,2,148.25,87%,128.25`,
		"",
	]);

	await page.getByRole("link", { name: "Review them" }).click();
	// The list then adds `selected=` for the receipt it previews, so match only the filter.
	await expect(page).toHaveURL(
		(url) => url.pathname === "/" && url.searchParams.get("filter") === "ready",
	);
	await expect(
		page.getByRole("button", { name: /^Ready \d+$/ }),
	).toHaveAttribute("aria-pressed", "true");
});
