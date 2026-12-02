import { useCallback, useSyncExternalStore } from "react";

export const MODES = ["light", "dark"] as const;
export type Mode = (typeof MODES)[number];

/** `swatch` is the palette's highlight in light mode, for the picker. */
export const PALETTES = [
	{ key: "violet", label: "Violet", swatch: "#5038c8" },
	{ key: "teal", label: "Teal", swatch: "#0f766e" },
	{ key: "rose", label: "Rose", swatch: "#be185d" },
	{ key: "graphite", label: "Graphite", swatch: "#45434d" },
] as const;
export type Palette = (typeof PALETTES)[number]["key"];

export type Theme = { mode: Mode; palette: Palette };

// index.html reads the same key before first paint, so keep the two in step.
const STORAGE_KEY = "receipts-theme";
// With nothing saved, the first mode follows the OS.
const fallback = (): Theme => ({
	mode: window.matchMedia("(prefers-color-scheme: dark)").matches
		? "dark"
		: "light",
	palette: "violet",
});

function read(): Theme {
	const base = fallback();
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
		return {
			mode: MODES.includes(saved.mode) ? saved.mode : base.mode,
			palette: PALETTES.some((p) => p.key === saved.palette)
				? saved.palette
				: base.palette,
		};
	} catch {
		return base;
	}
}

function apply({ mode, palette }: Theme) {
	const root = document.documentElement;
	root.classList.toggle("dark", mode === "dark");
	root.dataset.palette = palette;
	const background = getComputedStyle(root)
		.getPropertyValue("--background")
		.trim();
	for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
		meta.setAttribute("content", background);
}

let current = read();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useTheme() {
	const theme = useSyncExternalStore(subscribe, () => current);
	const set = useCallback((next: Partial<Theme>) => {
		current = { ...current, ...next };
		localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
		apply(current);
		for (const l of listeners) l();
	}, []);
	return [theme, set] as const;
}
