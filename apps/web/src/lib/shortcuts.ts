import { useEffect, useEffectEvent } from "react";

export const isTyping = (t: EventTarget | null) =>
	t instanceof HTMLElement &&
	(t.isContentEditable ||
		["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
		t.getAttribute("role") === "combobox");

type Handler = (e: KeyboardEvent) => void;

/**
 * Single-key shortcuts, by `KeyboardEvent.key`. They stay quiet while the
 * user types, holds a modifier, or has a dialog or menu open.
 */
export function useShortcuts(keys: Record<string, Handler | undefined>) {
	const onKey = useEffectEvent((e: KeyboardEvent) => {
		if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
		if (isTyping(e.target)) return;
		// Enter on a focused link or button already does what it says.
		if (
			(e.key === "Enter" || e.key === " ") &&
			e.target instanceof Element &&
			e.target.closest("a, button, [role=button]")
		)
			return;
		if (document.querySelector("[role=dialog], [role=menu], [role=listbox]"))
			return;
		const handler = keys[e.key];
		if (!handler) return;
		e.preventDefault();
		handler(e);
	});
	useEffect(() => {
		const handler = (e: KeyboardEvent) => onKey(e);
		window.addEventListener("keydown", handler);
		return () => window.removeEventListener("keydown", handler);
	}, []);
}

/** What the ? dialog lists. Keep it in step with the useShortcuts calls. */
export const SHORTCUT_GROUPS = [
	{
		title: "Receipts",
		items: [
			{ keys: ["j", "k"], label: "Next or previous receipt" },
			{ keys: ["Enter", "o"], label: "Open the receipt for review" },
			{ keys: ["u"], label: "Upload receipts" },
			{ keys: ["Esc"], label: "Close the preview" },
		],
	},
	{
		title: "Review",
		items: [
			{ keys: ["j", "k"], label: "Next or previous receipt" },
			{ keys: ["a"], label: "Approve" },
			{ keys: ["Esc"], label: "Leave the field, then back to the list" },
			{ keys: ["+", "-", "0"], label: "Zoom the photo in, out, or to fit" },
		],
	},
	{
		title: "Anywhere",
		items: [{ keys: ["?"], label: "Show these shortcuts" }],
	},
] as const;
