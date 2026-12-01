import type { ReceiptDto, ReceiptPatch } from "@receipts/schemas";
import { useRef, useState } from "react";

export type SaveStatus =
	| { kind: "idle" }
	| { kind: "saving" }
	| { kind: "saved" }
	| { kind: "error"; message: string };

type Options = {
	/** What differs from the server right now. Read when a request goes out, not when it is asked for. */
	diff: () => ReceiptPatch;
	send: (patch: ReceiptPatch) => Promise<ReceiptDto>;
	onSaved: (receipt: ReceiptDto) => void;
	onStatus: (status: SaveStatus) => void;
};

/**
 * Saves edits one request at a time. Each request carries whatever differs
 * when it goes out, so edits made while one is in flight ride in the next,
 * and a response never replaces what is in the form.
 */
export function createAutosave(options: () => Options) {
	let queue = Promise.resolve();
	let unsettled = 0;

	/** Resolves true once everything asked for so far is saved. */
	function save(extra: ReceiptPatch = {}): Promise<boolean> {
		unsettled++;
		const run = queue.then(async () => {
			const { diff, send, onSaved, onStatus } = options();
			try {
				const patch = { ...diff(), ...extra };
				if (Object.keys(patch).length === 0) return true;
				onStatus({ kind: "saving" });
				onSaved(await send(patch));
				onStatus({ kind: "saved" });
				return true;
			} catch (e) {
				onStatus({
					kind: "error",
					message: e instanceof Error ? e.message : String(e),
				});
				return false;
			} finally {
				unsettled--;
			}
		});
		queue = run.then(() => undefined);
		return run;
	}

	/** True while a save is queued or in flight, when a copy from the server may be older than the form. */
	const pending = () => unsettled > 0;

	return { save, pending };
}

export function useAutosave(options: Omit<Options, "onStatus">) {
	const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
	const latest = useRef(options);
	latest.current = options;
	const [saver] = useState(() =>
		createAutosave(() => ({ ...latest.current, onStatus: setStatus })),
	);
	return { ...saver, status };
}
