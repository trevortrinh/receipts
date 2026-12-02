import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import {
	type APIRequestContext,
	test as base,
	expect,
	type Locator,
	type Page,
} from "@playwright/test";
import pg from "pg";

export { expect };

const CASES = path.resolve(import.meta.dirname, "../../evals/cases");

export type Photo = { name: string; mimeType: string; buffer: Buffer };

/**
 * A committed receipt photo with a PNG text chunk added after the header, so
 * its bytes are unique and the API treats it as a new receipt.
 */
export function photo(label: string, source = "blue_door_cafe"): Photo {
	const png = readFileSync(path.join(CASES, source, "image.png"));
	const body = Buffer.concat([
		Buffer.from("tEXt"),
		Buffer.from(`Comment\0${label}`, "latin1"),
	]);
	const chunk = Buffer.alloc(body.length + 8);
	chunk.writeUInt32BE(body.length - 4, 0);
	body.copy(chunk, 4);
	chunk.writeUInt32BE(crc32(body), body.length + 4);
	// 8-byte signature plus the 25-byte IHDR chunk.
	const afterHeader = 33;
	return {
		name: `${label}.png`,
		mimeType: "image/png",
		buffer: Buffer.concat([
			png.subarray(0, afterHeader),
			chunk,
			png.subarray(afterHeader),
		]),
	};
}

export type Seed = {
	merchant: string;
	purchasedOn?: string;
	total?: string;
	category?: string;
	deductiblePct?: number | null;
	approve?: boolean;
	/** Flags the read as needing review, with a total that disagrees with the subtotal and tax. */
	needsReview?: boolean;
};

export type Receipt = { id: string; title: string; file: Photo };

type Receipts = {
	/**
	 * Uploads a unique photo, waits for the fake extractor to read it, then
	 * saves the seed's fields as a person would. The merchant gets a unique
	 * suffix, so a test finds its own rows among the other tests'.
	 */
	add(seed: Seed): Promise<Receipt>;
};

let yearsTaken = 0;

async function waitUntilRead(api: APIRequestContext, id: string) {
	await expect
		.poll(
			async () => {
				const res = await api.get(`/api/documents/${id}`);
				const doc = await res.json();
				return doc.latestRun?.status;
			},
			{ timeout: 20_000, message: `receipt ${id} was not read` },
		)
		.toMatch(/^(succeeded|needs_review|failed)$/);
}

async function flagNeedsReview(id: string) {
	const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
	await db.connect();
	try {
		await db.query(
			`update extraction_runs set status = 'needs_review', "failedChecks" = '["subtotal_tax_tip_match_total"]' where "documentId" = $1`,
			[id],
		);
	} finally {
		await db.end();
	}
}

export const test = base.extend<{
	receipts: Receipts;
	/** A year no other test in the run uses, for checks that count every receipt in a year. */
	year: number;
	/** Fails the test on any console error or uncaught exception, except those a test allows. */
	pageErrors: { allow(pattern: RegExp): void };
}>({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright reads fixture dependencies from the destructured argument
	baseURL: async ({}, use) => {
		await use(process.env.E2E_BASE_URL);
	},

	pageErrors: [
		async ({ page }, use) => {
			const errors: string[] = [];
			const allowed: RegExp[] = [];
			page.on("console", (m) => {
				if (m.type() !== "error") return;
				const line = `${m.text()} (${m.location().url})`;
				if (!allowed.some((p) => p.test(line))) errors.push(line);
			});
			page.on("pageerror", (e) => errors.push(e.message));
			await use({ allow: (pattern) => allowed.push(pattern) });
			expect(errors, "the page logged errors").toEqual([]);
		},
		{ auto: true },
	],

	// biome-ignore lint/correctness/noEmptyPattern: Playwright reads fixture dependencies from the destructured argument
	year: async ({}, use, info) => {
		// Worker indexes are unique within a run, and a worker runs one test at a time.
		await use(1900 + info.workerIndex * 10 + yearsTaken++);
	},

	// Receipts stay until the scratch database is dropped: deleting one while
	// another test's page shows it would fail that test with a 404.
	receipts: async ({ playwright }, use) => {
		const api = await playwright.request.newContext({
			baseURL: process.env.E2E_API_URL,
		});
		await use({
			async add({ merchant, approve, needsReview, ...fields }) {
				const suffix = randomBytes(3).toString("hex");
				const title = `${merchant} ${suffix}`;
				const file = photo(`${merchant}-${suffix}`.replaceAll(" ", "-"));
				const res = await api.post("/api/documents", {
					multipart: { file },
				});
				expect(res.status(), await res.text()).toBe(201);
				const { document } = await res.json();
				await waitUntilRead(api, document.id);
				const patch = await api.patch(`/api/documents/${document.id}/receipt`, {
					data: {
						merchant: title,
						...(needsReview ? { total: "120.00" } : {}),
						...fields,
						...(approve ? { approve } : {}),
					},
				});
				expect(patch.ok(), await patch.text()).toBe(true);
				if (needsReview) await flagNeedsReview(document.id);
				return { id: document.id, title, file };
			},
		});
		await api.dispose();
	},
});

export const rowOf = (page: Page, title: string) =>
	page.getByRole("row").filter({ hasText: title });

/** The row that links to a receipt, for rows whose title the test does not know. */
export const rowById = (page: Page, id: string) =>
	page
		.getByRole("row")
		.filter({ has: page.locator(`a[href^="/documents/${id}"]`) });

export const visible = (l: Locator) => l.filter({ visible: true });

export const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

/**
 * Opens a receipt from the list. Beside the preview panel the first click on
 * a row previews it and a second opens it; without the panel one click opens it.
 */
export async function openReview(page: Page, title: string) {
	const link = rowOf(page, title).getByRole("link");
	await expect(link).toBeVisible();
	const preview = page
		.getByRole("complementary", { name: "Receipt details" })
		.getByRole("heading", { name: title });
	if (isWide(page) && !(await preview.isVisible())) {
		await link.click();
		await expect(preview).toBeVisible();
	}
	await link.click();
	await expect(
		page.getByRole("heading", { level: 1, name: title }),
	).toBeVisible();
}
