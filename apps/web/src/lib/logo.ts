// Logo geometry, shared by the header (components/Logo.tsx) and the icon
// generator (scripts/og.ts). Each mark is drawn on a 24 grid (24px and up) and
// again on a 16 grid on whole pixels for the favicon. To switch logos, change
// LOGO_KEY in brand.ts and run `bun run --filter @receipts/web og`.

type Attrs = Record<string, string | number>;
export type Hole = readonly ["path" | "circle" | "rect", Attrs];
/** A filled shape plus the holes cut out of it, so a dark tab shows through them. */
type Layer = { d: string; holes: Hole[] };
export type Grid = 16 | 24;

export type Mark =
	| { name: string; kind: "filled"; layers: Record<Grid, Layer[]> }
	| {
			name: string;
			kind: "stroke";
			strokeWidth: number;
			paths: Record<Grid, string[]>;
	  };

const ink = { fill: "#000" };
const waveStroke = {
	stroke: "#000",
	strokeWidth: 1.5,
	fill: "none",
	strokeLinecap: "round",
	strokeLinejoin: "round",
};

export const MARKS = {
	roll: {
		name: "Printer roll",
		kind: "filled",
		layers: {
			24: [
				{
					d: "M6 2H18A4 4 0 0 1 18 10H6A4 4 0 0 1 6 2Z",
					holes: [
						[
							"path",
							{
								d: "M18 2A4 4 0 0 0 18 10",
								stroke: "#000",
								strokeWidth: 1.25,
								fill: "none",
							},
						],
						["circle", { cx: 18, cy: 6, r: 1.25, ...ink }],
					],
				},
				{
					d: "M4 10.5H16V21L14 19.5L12 21L10 19.5L8 21L6 19.5L4 21Z",
					holes: [
						[
							"path",
							{
								d: "M6.5 13.75c.8-1 1.6-1 2.3 0s1.5 1 2.3 0 1.5-1 2.4 0M6.5 17c.8-1 1.6-1 2.3 0s1.5 1 2.2 0",
								...waveStroke,
							},
						],
					],
				},
			],
			16: [
				{
					d: "M3.5 1H12.5A3 3 0 0 1 12.5 7H3.5A3 3 0 0 1 3.5 1Z",
					holes: [["rect", { x: 11, y: 3, width: 2, height: 2, ...ink }]],
				},
				{
					d: "M3 7H11V15L9 13L7 15L5 13L3 15Z",
					holes: [["rect", { x: 5, y: 9, width: 4, height: 2, ...ink }]],
				},
			],
		},
	},
	spool: {
		name: "Spool",
		kind: "filled",
		layers: {
			24: [
				{
					d: "M7 2H20V21L18 19.5L16 21L14 19.5L12 21L10 19.5L8 21V12",
					holes: [
						["circle", { cx: 7, cy: 7, r: 6.5, ...ink }],
						[
							"path",
							{
								d: "M14.5 5.5c.7-.9 1.3-.9 1.9 0s1.3.9 1.9 0M10 14.5c.8-1 1.6-1 2.3 0s1.5 1 2.3 0 1.5-1 2.3 0M10 17.25c.8-1 1.6-1 2.3 0s1.5 1 2.2 0",
								...waveStroke,
							},
						],
					],
				},
				{
					d: "M7 2A5 5 0 1 0 7 12A5 5 0 1 0 7 2Z",
					holes: [["circle", { cx: 7, cy: 7, r: 1.75, ...ink }]],
				},
			],
			16: [
				{
					d: "M5 1H15V15L13 13L11 15L9 13L7 15L5 13Z",
					holes: [
						["circle", { cx: 5, cy: 5, r: 5.5, ...ink }],
						["rect", { x: 8, y: 9, width: 5, height: 2, ...ink }],
					],
				},
				{
					d: "M5 1A4 4 0 1 0 5 9A4 4 0 1 0 5 1Z",
					holes: [["rect", { x: 4, y: 4, width: 2, height: 2, ...ink }]],
				},
			],
		},
	},
	mono: {
		name: "Monoline",
		kind: "stroke",
		strokeWidth: 1.5,
		paths: {
			24: [
				"M6 2.75H18A3.25 3.25 0 0 1 18 9.25H6A3.25 3.25 0 0 1 6 2.75ZM18 2.75A3.25 3.25 0 0 0 18 9.25",
				"M5 9.25V21L7 19.5L9 21L11 19.5L13 21L15 19.5L17 21V9.25M8 13.5c.8-1 1.6-1 2.3 0s1.5 1 2.3 0M8 16.75c.6-.8 1.2-.8 1.8 0",
			],
			16: [
				"M3.5 1.75H12.5A2.25 2.25 0 0 1 12.5 6.25H3.5A2.25 2.25 0 0 1 3.5 1.75ZM3.75 6.25V14.25L5.5 13L7.25 14.25L9 13L10.75 14.25V6.25M6 9.25H8.5",
			],
		},
	},
} satisfies Record<string, Mark>;

export type LogoKey = keyof typeof MARKS;

export const maskId = (uid: string, grid: Grid, i: number) =>
	`${uid}-${grid}-${i}`;

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const attrString = (a: Attrs) =>
	Object.entries(a)
		.map(([k, v]) => `${kebab(k)}="${v}"`)
		.join(" ");

/** The mark as an SVG string, for scripts that cannot render React. */
export function logoSvg(
	key: LogoKey,
	grid: Grid,
	size: number,
	{ color = "currentColor", uid = "logo", extra = "" } = {},
) {
	const mark: Mark = MARKS[key];
	const open = `<svg width="${size}" height="${size}" viewBox="0 0 ${grid} ${grid}" ${extra}>`;
	if (mark.kind === "stroke") {
		return `${open}<g fill="none" stroke="${color}" stroke-width="${mark.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${mark.paths[grid].map((d) => `<path d="${d}"/>`).join("")}</g></svg>`;
	}
	const layers = mark.layers[grid];
	const defs = layers
		.map(
			(l, i) =>
				`<mask id="${maskId(uid, grid, i)}" maskUnits="userSpaceOnUse" x="0" y="0" width="${grid}" height="${grid}"><rect width="${grid}" height="${grid}" fill="#fff"/>${l.holes.map(([tag, a]) => `<${tag} ${attrString(a)}/>`).join("")}</mask>`,
		)
		.join("");
	const shapes = layers
		.map(
			(l, i) =>
				`<path d="${l.d}" fill="${color}" mask="url(#${maskId(uid, grid, i)})"/>`,
		)
		.join("");
	return `${open}<defs>${defs}</defs>${shapes}</svg>`;
}
