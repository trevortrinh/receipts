import { SUPPORTED_MIME_TYPES } from "@receipts/schemas";

const UPLOAD_MIME_TYPES: readonly string[] = [
	...SUPPORTED_MIME_TYPES,
	"application/pdf",
];

/** The file input's `accept`. */
export const UPLOAD_ACCEPT = [...UPLOAD_MIME_TYPES, ".pdf"].join(",");

/**
 * Whether the server takes this file. Some systems leave `File.type` empty
 * for a PDF, so an untyped file named .pdf counts as one.
 */
export const isUploadable = (file: File) =>
	file.type === ""
		? file.name.toLowerCase().endsWith(".pdf")
		: UPLOAD_MIME_TYPES.includes(file.type);
