import type {
	DocumentDetailDto,
	DocumentSummaryDto,
	ReceiptDto,
	ReceiptPatch,
	ReportDto,
	RunDto,
	UploadResponse,
} from "@receipts/schemas";

const PREFIX = "/api";

export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(PREFIX + path, init);
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new ApiError(res.status, body || res.statusText);
	}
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
};
