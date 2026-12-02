import { CURRENT_PROMPT_VERSION } from "@receipts/extractor";
import type {
	ExtractConfig,
	ExtractInput,
	ExtractResult,
	ImageMimeType,
	OcrResult,
} from "@receipts/schemas";
import type { CleanupJob } from "./cleanup";
import type { Config } from "./config";
import type { Db, Tx } from "./db/client";
import type { Storage } from "./storage";

export type Extractor = {
	extract(input: ExtractInput, config: ExtractConfig): Promise<ExtractResult>;
	ocr(
		image: Uint8Array,
		mimeType: ImageMimeType,
		ocrUrl: string,
	): Promise<OcrResult>;
	estimateCostUsd(model: string, usage: ExtractResult["usage"]): number | null;
};

export type Deps = {
	config: Config;
	db: Db;
	storage: Storage;
	extractor: Extractor;
	enqueueExtract(tx: Tx, runId: string): Promise<void>;
	enqueueCleanup(
		tx: Tx,
		job: CleanupJob,
		startAfterSeconds?: number,
	): Promise<void>;
};

export function extractConfigOf(config: Config): ExtractConfig {
	return {
		model: config.EXTRACT_MODEL,
		effort: config.EXTRACT_EFFORT,
		promptVersion: CURRENT_PROMPT_VERSION,
	};
}
