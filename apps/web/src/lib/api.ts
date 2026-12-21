import {
	API_PREFIX,
	type DocumentDetailDto,
	type DocumentSummaryDto,
	type InsightsDto,
	type MetaDto,
	type ReceiptDto,
	type ReceiptPatch,
	type ReportDto,
	type RunDto,
	type ThumbWidth,
	type UploadResponse,
} from "@receipts/schemas";

/** The status of an ApiError for a request that never got an answer. */
export const OFFLINE = 0;

export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

function readableError(status: number, body: string): string {
	let message = body;
	try {
		message = (JSON.parse(body) as { error?: string }).error ?? body;
	} catch {}
	const field = message.match(/→ at (\S+)/)?.[1];
	if (status === 400) {
		return field
			? `One value isn't valid: ${field}.`
			: "Some values aren't valid.";
	}
	if (status === 404) return "This receipt no longer exists.";
	if (status >= 500) return "Something went wrong on the server. Try again.";
	return message.replace(/^✖\s*/, "");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(API_PREFIX + path, init).catch(() => {
		throw new ApiError(OFFLINE, "The server could not be reached.");
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new ApiError(
			res.status,
			readableError(res.status, body || res.statusText),
		);
	}
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
	method,
	headers: { "content-type": "application/json" },
	body: JSON.stringify(body),
});

export const api = {
	listDocuments: () => request<DocumentSummaryDto[]>("/documents"),
	getDocument: (id: string) =>
		request<DocumentDetailDto>(`/documents/${encodeURIComponent(id)}`),
	upload: (file: File) => {
		const form = new FormData();
		form.set("file", file);
		return request<UploadResponse>("/documents", {
			method: "POST",
			body: form,
		});
	},
	thumbUrl: (id: string, width: ThumbWidth) =>
		`${API_PREFIX}/documents/${encodeURIComponent(id)}/thumb?w=${width}`,
	deleteDocument: (id: string) =>
		request<void>(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
	rerun: (id: string) =>
		request<RunDto>(`/documents/${encodeURIComponent(id)}/rerun`, {
			method: "POST",
		}),
	patchReceipt: (id: string, patch: ReceiptPatch) =>
		request<ReceiptDto>(
			`/documents/${encodeURIComponent(id)}/receipt`,
			json("PATCH", patch),
		),
	report: (year: number) => request<ReportDto>(`/report?year=${year}`),
	insights: (year: number) => request<InsightsDto>(`/insights?year=${year}`),
	meta: () => request<MetaDto>("/meta"),
};
