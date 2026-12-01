// Logo geometry, shared by the header (components/Logo.tsx) and the icon
// generator (scripts/og.ts). Each animal is drawn on a 24 grid (24px and up)
// and again on a 16 grid on whole pixels for the favicon. To switch animals,
// change LOGO_KEY in brand.ts and run `bun run --filter @receipts/web og`.

export type Grid = 16 | 24;
/** Shade of a fold: 0 is the deepest, 1 the paper's own colour, 2 the lit side. */
export type Tone = 0 | 1 | 2;
/** One folded face of the paper: polygon points on the grid, and its shade. */
export type Facet = readonly [points: string, tone: Tone];
export type Mark = { name: string; facets: Record<Grid, readonly Facet[]> };

/** Shades of the accent, darkest first. The dark set is for dark browser tabs. */
export const TONES = {
	light: ["#36239a", "#5038c8", "#8c7cf0"],
	dark: ["#7a66e8", "#a08ff5", "#d2c9fc"],
} as const;

export const MARKS = {
	fox: {
		name: "Fox",
		facets: {
			24: [
				["3,3 9,9 3,12", 0],
				["21,3 21,12 15,9", 0],
				["3,12 9,9 12,9 12,15", 1],
				["12,9 15,9 21,12 12,15", 2],
				["3,12 12,15 12,21", 2],
				["21,12 12,21 12,15", 1],
			],
			16: [
				["1,1 6,6 1,8", 0],
				["15,1 15,8 10,6", 0],
				["1,8 6,6 8,6 8,10", 1],
				["8,6 10,6 15,8 8,10", 2],
				["1,8 8,10 8,15", 2],
				["15,8 8,15 8,10", 1],
			],
		},
	},
	crane: {
		name: "Crane",
		facets: {
			24: [
				["4,15 13,15 13,20", 1],
				["13,15 20,15 13,20", 0],
				["9,15 21,2 14,15", 2],
				["14,15 21,2 18,15", 0],
				["4,15 8,15 4,4", 1],
				["4,4 6,5 1,9", 0],
				["18,15 20,15 23,11", 1],
			],
			16: [
				["3,11 9,11 9,14", 1],
				["9,11 14,11 9,14", 0],
				["6,11 14,2 9,11", 2],
				["9,11 14,2 12,11", 0],
				["3,11 6,11 3,3", 1],
				["3,3 4,4 1,6", 0],
				["12,11 14,11 15,8", 1],
			],
		},
	},
	// The raised, forked fluke and the eye carry the read at 16px; without
	// them the body alone reads as a slipper or a teapot.
	whale: {
		name: "Whale",
		facets: {
			24: [
				["1,14 7,11 14,11 20,16 17,19 1,19", 1],
				["1,19 17,19 11,22 4,22", 2],
				["15,8 19,8 20,16 14,12", 0],
				["11,2 17,6 17,9 11,5", 2],
				["23,2 23,5 17,9 17,6", 0],
				["4,14 5,14 5,15 4,15", 0],
			],
			16: [
				["1,10 5,8 10,8 14,11 12,13 1,13", 1],
				["1,13 12,13 8,15 3,15", 2],
				["11,6 13,6 14,11 10,9", 0],
				["8,2 12,5 12,7 8,4", 2],
				["16,2 16,4 12,7 12,5", 0],
				["3,10 4,10 4,11 3,11", 0],
			],
		},
	},
	swan: {
		name: "Swan",
		facets: {
			24: [
				["2,13 22,7 17,19 6,19", 1],
				["9,13 22,7 15,17", 2],
				["3,14 8,14 6,3", 0],
				["6,3 2,6 7,6", 0],
			],
			16: [
				["1,10 15,6 11,14 4,14", 1],
				["6,10 15,6 10,12", 2],
				["2,10 5,10 4,3", 0],
				["4,3 1,5 5,5", 0],
			],
		},
	},
} as const satisfies Record<string, Mark>;

export type LogoKey = keyof typeof MARKS;

/**
 * The mark as an SVG string, for scripts that cannot render React. Each shape
 * carries a `t<tone>` class so a stylesheet can recolour it, as the favicon
 * does for dark tabs.
 */
export function logoSvg(
	key: LogoKey,
	grid: Grid,
	size: number,
	{ tones = TONES.light as readonly string[], extra = "" } = {},
) {
	const facets: readonly Facet[] = MARKS[key].facets[grid];
	// The whole silhouette in the middle tone first, so antialiased seams
	// between facets show paper colour instead of the background.
	const under = facets.map(([p]) => `<polygon points="${p}"/>`).join("");
	const over = facets
		.map(
			([p, t]) => `<polygon class="t${t}" points="${p}" fill="${tones[t]}"/>`,
		)
		.join("");
	return `<svg width="${size}" height="${size}" viewBox="0 0 ${grid} ${grid}" ${extra}><g class="t1" fill="${tones[1]}">${under}</g>${over}</svg>`;
}
