import { SAMPLES } from "../../apps/web/src/lib/samples";
import { expect, photo, rowById, test, visible } from "./fixtures";

test("a dropped photo becomes a row that finishes reading", async ({
	page,
}) => {
	await page.goto("/");
	await expect(
		page.getByRole("heading", { name: "Receipts", exact: true }),
	).toBeVisible();

	const file = photo(`dropped-${crypto.randomUUID()}`, "harbor_inn");
	const dataTransfer = await page.evaluateHandle(
		({ base64, name, type }) => {
			const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
			const dt = new DataTransfer();
			dt.items.add(new File([bytes], name, { type }));
			return dt;
		},
		{
			base64: file.buffer.toString("base64"),
			name: file.name,
			type: file.mimeType,
		},
	);
	const zone = page.getByRole("region", {
		name: /Drop receipt images anywhere here/,
	});
	const uploaded = page.waitForResponse(
		(r) =>
			r.request().method() === "POST" && r.url().endsWith("/api/documents"),
	);
	await zone.dispatchEvent("dragover", { dataTransfer });
	await expect(page.getByText("Drop to add receipts")).toBeVisible();
	await zone.dispatchEvent("drop", { dataTransfer });

	const { document } = await (await uploaded).json();
	const row = rowById(page, document.id);
	await expect(row).toBeVisible();
	await expect(visible(row.getByText(/^(Ready|Needs review)$/))).toBeVisible({
		timeout: 20_000,
	});
});

test("uploading a photo twice offers the receipt already there", async ({
	page,
	receipts,
}) => {
	const original = await receipts.add({ merchant: "Twice Tavern" });
	await page.goto("/");
	await expect(
		page.getByRole("heading", { name: "Receipts", exact: true }),
	).toBeVisible();

	const chooser = page.waitForEvent("filechooser");
	await page.getByRole("button", { name: "Upload receipts" }).click();
	await (await chooser).setFiles(original.file);

	await expect(
		page.getByText(`Already uploaded: ${original.title}`),
	).toBeVisible();
	await page.getByRole("button", { name: "Open", exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`/documents/${original.id}`));
	await expect(
		page.getByRole("heading", { level: 1, name: original.title }),
	).toBeVisible();
});

test("an empty list can load the sample receipts", async ({ page }) => {
	// The suite's database is shared, so the first list answers as a fresh install would.
	let uploading = false;
	await page.route(
		(url) => url.pathname === "/api/documents",
		(route) => {
			const request = route.request();
			if (request.method() === "POST") uploading = true;
			if (request.method() !== "GET" || uploading) return route.continue();
			return route.fulfill({ json: [] });
		},
	);
	const uploaded: string[] = [];
	page.on("response", async (r) => {
		if (r.request().method() === "POST" && r.url().endsWith("/api/documents"))
			uploaded.push((await r.json()).document.id);
	});

	await page.goto("/");
	await expect(page.getByText("No receipts yet")).toBeVisible();
	const button = page.getByRole("button", { name: "Load sample receipts" });
	await button.click();
	await expect(
		page.getByRole("button", { name: "Loading samples..." }),
	).toBeDisabled();

	await expect
		.poll(() => uploaded.length, { timeout: 20_000 })
		.toBe(SAMPLES.length);
	for (const id of uploaded) await expect(rowById(page, id)).toBeVisible();
	await expect(page.getByText("No receipts yet")).toBeHidden();
});
