import { z } from "zod";
import type { Grounding, ItemGrounding, OcrResult } from "./ocr";
import type { Receipt } from "./receipt";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const Effort = z.enum(EFFORTS);
export type Effort = z.infer<typeof Effort>;

export const SUPPORTED_MIME_TYPES = [
	"image/jpeg",
	"image/png",
	"image/webp",
] as const;
export type ImageMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

export type ExtractConfig = {
	model: string;
	effort: Effort;
	promptVersion: string;
};

export type ExtractInput = {
	image: Uint8Array;
	mimeType: ImageMimeType;
	ocr: OcrResult | null;
};

export type CheckName =
	| "line_items_match_subtotal"
	| "subtotal_tax_tip_match_total"
	| "tip_shown_but_missing"
	| "total_present"
	| "date_present";

export type ExtractResult = {
	output: Receipt;
	grounding: Grounding;
	itemGrounding: ItemGrounding;
	failedChecks: CheckName[];
	usage: { inputTokens: number; outputTokens: number };
};

export const RUN_STATUSES = [
	"queued",
	"running",
	"succeeded",
	"needs_review",
	"failed",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
