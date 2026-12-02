import type { ReceiptDto, ReceiptPatch } from "@receipts/schemas";
import { useEffect, useRef, useState } from "react";
import { ApiError, OFFLINE } from "./api";
import { diffForm, type FormValues, mergeServer, toFormValues } from "./fields";

export type SaveStatus =
	| { kind: "idle" }
	| { kind: "saving" }
	| { kind: "saved" }
	| { kind: "error"; message: string };

/** The form after the server's values came in, and the keys that took them. */
export type Merged = ReturnType<typeof mergeServer>;

type Options = {
	/** The form as it stands. Read when a request goes out and again when its answer arrives. */
	form: () => FormValues;
	send: (patch: ReceiptPatch) => Promise<ReceiptDto>;
	/** `merged.changed` names the fields whose form value must change to the server's. `patch` is what the request carried. */
	onSaved: (receipt: ReceiptDto, merged: Merged, patch: ReceiptPatch) => void;
	onStatus: (status: SaveStatus) => void;
};

/**
 * Saves edits one request at a time. Each request carries whatever differs
 * from the server when it goes out, so edits made while one is in flight ride
 * in the next, and a response never replaces what is in the form.
 */
export function createAutosave(initial: FormValues, options: () => Options) {
	let queue = Promise.resolve();
	let unsettled = 0;
	// What the server holds, as form values.
	let synced = initial;

	/**
	 * Takes a receipt the server holds, keeping the form's unsaved edits. An
	 * edit is unsaved when the field differs from `told`, what the server was
	 * last told for it.
	 */
	function adopt(receipt: ReceiptDto | null, told = synced): Merged {
		const server = toFormValues(receipt);
		const merged = mergeServer(told, options().form(), server);
		synced = server;
		return merged;
	}

	/** Resolves true once everything asked for so far is saved. */
	function save(extra: ReceiptPatch = {}): Promise<boolean> {
		unsettled++;
		const run = queue.then(async () => {
			const { form, send, onSaved, onStatus } = options();
			try {
				const draft = form();
				const edits = diffForm(synced, draft);
				const patch = { ...edits, ...extra };
				if (Object.keys(patch).length === 0) return true;
				// The request tells the server the draft's value for each field it
				// carries. A field the person changes after that, even back to the
				// value from before, differs from it and goes out in the next request.
				const told = { ...synced };
				for (const key of Object.keys(edits))
					Object.assign(told, { [key]: draft[key as keyof FormValues] });
				onStatus({ kind: "saving" });
				const receipt = await send(patch);
				// Usually a no-op. If something else changed the receipt while this
				// save was out, e.g. a read finishing, its values arrive here.
				onSaved(receipt, adopt(receipt, told), patch);
				onStatus({ kind: "saved" });
				return true;
			} catch (e) {
				onStatus({
					kind: "error",
					message:
						e instanceof ApiError && e.status === OFFLINE
							? "The server could not be reached. It saves again when your connection comes back."
							: e instanceof Error
								? e.message
								: String(e),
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

	/** True while the form holds an edit the server does not have yet. */
	const unsaved = () =>
		pending() || Object.keys(diffForm(synced, options().form())).length > 0;

	return { save, pending, unsaved, adopt };
}

export function useAutosave(
	initial: FormValues,
	options: Omit<Options, "onStatus">,
) {
	const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
	const latest = useRef(options);
	latest.current = options;
	const [saver] = useState(() =>
		createAutosave(initial, () => ({ ...latest.current, onStatus: setStatus })),
	);

	const failed = status.kind === "error";
	useEffect(() => {
		if (!failed) return;
		const retry = () => saver.save();
		window.addEventListener("online", retry);
		return () => window.removeEventListener("online", retry);
	}, [failed, saver]);

	// Closing the tab or typing an address does not blur the field, so its
	// edit would go unsaved without a word.
	useEffect(() => {
		const warn = (e: BeforeUnloadEvent) => {
			if (!saver.unsaved()) return;
			saver.save();
			e.preventDefault();
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [saver]);

	return { ...saver, status };
}
