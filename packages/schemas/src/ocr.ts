import { z } from "zod";
import { GROUNDED_FIELDS } from "./receipt";

export const Box = z
	.tuple([z.number(), z.number(), z.number(), z.number()])
	.describe("[x0, y0, x1, y1] as fractions of page width and height");
export type Box = z.infer<typeof Box>;

export const OcrLine = z.object({
	text: z.string(),
	box: Box,
	confidence: z.number().min(0).max(1),
});
export type OcrLine = z.infer<typeof OcrLine>;

export const OcrPage = z.object({
	width: z.number().int(),
	height: z.number().int(),
	lines: z.array(OcrLine),
});

export const OcrResult = z.object({
	engine: z.string(),
	engine_version: z.string(),
	pages: z.array(OcrPage),
});
export type OcrResult = z.infer<typeof OcrResult>;

export const FieldGrounding = z.object({
	page: z.number().int(),
	box: Box,
	matched_text: z.string(),
	ocr_confidence: z.number(),
});
export type FieldGrounding = z.infer<typeof FieldGrounding>;

export const Grounding = z.record(
	z.enum(GROUNDED_FIELDS),
	FieldGrounding.nullable(),
);
export type Grounding = z.infer<typeof Grounding>;

export const ItemGrounding = z.array(FieldGrounding.nullable());
export type ItemGrounding = z.infer<typeof ItemGrounding>;
