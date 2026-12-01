import type Anthropic from "@anthropic-ai/sdk";
import type {
	ExtractConfig,
	ExtractInput,
	ExtractResult,
	ImageMimeType,
	OcrResult,
} from "@receipts/schemas";

export async function extractReceipt(
	_input: ExtractInput,
	_config: ExtractConfig,
	_client?: Anthropic,
): Promise<ExtractResult> {
	throw new Error("extractReceipt not implemented");
}

export async function runOcr(
	_image: Uint8Array,
	_mimeType: ImageMimeType,
	_ocrUrl: string,
): Promise<OcrResult> {
	throw new Error("runOcr not implemented");
}

export function estimateCostUsd(
	_model: string,
	_usage: ExtractResult["usage"],
): number | null {
	return null;
}
