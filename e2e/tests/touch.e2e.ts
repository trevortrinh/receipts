import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Apple's and WCAG's minimum for something a finger presses. */
const TAP = 44;

/** Every visible control smaller than TAP on either side, as "label WxH". */
function smallControls(page: Page) {
	return page.evaluate((min) => {
		const selector =
			"a[href], button, input:not([type=hidden]), select, textarea, [role=combobox], [tabindex]:not([tabindex='-1'])";
		return [...document.querySelectorAll<HTMLElement>(selector)]
			.filter((el) => el.checkVisibility() && !el.closest(".sr-only"))
			.map((el) => {
				const r = el.getBoundingClientRect();
				const name =
					el.getAttribute("aria-label") ??
					(el.textContent?.trim() || el.tagName.toLowerCase());
				return { name, w: Math.round(r.width), h: Math.round(r.height) };
			})
			.filter((c) => c.w > 1 && (c.w < min || c.h < min))
			.map((c) => `${c.name} ${c.w}x${c.h}`);
	}, TAP);
}

async function pickYear(page: Page, year: number) {
	await page.getByRole("combobox", { name: "Tax year" }).click();
	await page.getByRole("option", { name: String(year), exact: true }).click();
}

test("every control on the four pages is at least 44px on a touch screen", async ({
	page,
	receipts,
	year,
}, info) => {
	test.skip(info.project.name !== "phone", "touch sizes apply to the phone");
	const [approved, waiting] = await Promise.all([
		receipts.add({
			merchant: "Tap Approved",
			purchasedOn: `${year}-03-01`,
			deductiblePct: 100,
			approve: true,
		}),
		receipts.add({ merchant: "Tap Waiting", purchasedOn: `${year}-03-02` }),
	]);

	await page.goto("/");
	await expect(page.getByRole("link", { name: approved.title })).toBeVisible();
	expect.soft(await smallControls(page), "list").toEqual([]);

	await page.goto(`/documents/${waiting.id}`);
	await expect(
		page.getByRole("heading", { level: 1, name: waiting.title }),
	).toBeVisible();
	expect.soft(await smallControls(page), "review").toEqual([]);

	await page.goto("/report");
	await pickYear(page, year);
	await expect(page.getByRole("link", { name: "Review them" })).toBeVisible();
	expect.soft(await smallControls(page), "write-offs").toEqual([]);

	await page.goto("/insights");
	await pickYear(page, year);
	await expect(page.getByRole("button", { name: "By count" })).toBeVisible();
	expect.soft(await smallControls(page), "insights").toEqual([]);
});
