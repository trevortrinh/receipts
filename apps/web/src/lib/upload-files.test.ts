import { describe, expect, test } from "bun:test";
import { isUploadable, UPLOAD_ACCEPT } from "./upload-files";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("isUploadable", () => {
	test.each([
		["receipt.jpg", "image/jpeg"],
		["receipt.png", "image/png"],
		["receipt.webp", "image/webp"],
		["invoice.pdf", "application/pdf"],
		["invoice.pdf", ""],
		["INVOICE.PDF", ""],
	])("accepts %p typed %p", (name, type) => {
		expect(isUploadable(file(name, type))).toBe(true);
	});

	test.each([
		["notes.txt", "text/plain"],
		["notes.txt", ""],
		["photo.heic", "image/heic"],
		["invoice.pdf", "text/plain"],
	])("skips %p typed %p", (name, type) => {
		expect(isUploadable(file(name, type))).toBe(false);
	});

	test("the file picker offers PDFs by extension too", () => {
		expect(UPLOAD_ACCEPT.split(",")).toContain(".pdf");
	});
});
