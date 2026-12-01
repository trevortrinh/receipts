// Rebuilds the favicon, touch icons and share image in public/.
// Run after changing the app name or the logo: bun run --filter @receipts/web og
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { APP_NAME, LOGO_KEY } from "../src/lib/brand";
import { logoSvg } from "../src/lib/logo";

const PAPER = "#f7f6f2";
const ACCENT = "#5038c8";
const ACCENT_DARK = "#a08ff5";
const INK = "#17161c";
const MUTED = "#56535d";

/** The logo's 24 drawing on a square of `size`, placed at (x, y). */
function mark(size: number, x = 0, y = 0, uid = "m") {
	return logoSvg(LOGO_KEY, 24, size, {
		color: ACCENT,
		uid,
		extra: `x="${x}" y="${y}" aria-hidden="true"`,
	});
}

/** A paper tile with the mark centred at 60% of its size. */
function tile(size: number, x = 0, y = 0, radius = size * 0.22) {
	const m = size * 0.6;
	const off = (size - m) / 2;
	return `<g><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${PAPER}"/>${mark(m, x + off, y + off, `t${size}`)}</g>`;
}

// The 16 drawing sits on whole pixels for the tab. The colour comes from CSS,
// so a dark tab gets the lighter accent.
const favicon = `${logoSvg(LOGO_KEY, 16, 16, {
	color: "currentColor",
	uid: "fav",
	extra: 'xmlns="http://www.w3.org/2000/svg"',
}).replace(
	/^(<svg[^>]*>)/,
	`$1<title>${APP_NAME}</title><style>svg{color:${ACCENT}}@media (prefers-color-scheme: dark){svg{color:${ACCENT_DARK}}}</style>`,
)}
`;

const FONT = "Figtree, Helvetica Neue, Helvetica, Arial, sans-serif";

const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<title>${APP_NAME}</title>
<rect width="1200" height="630" fill="${PAPER}"/>
<rect x="0" y="618" width="1200" height="12" fill="${ACCENT}"/>
${mark(120, 96, 96, "og")}
<text x="96" y="352" font-family="${FONT}" font-size="104" font-weight="700" letter-spacing="-3" fill="${INK}">${APP_NAME}</text>
<text x="96" y="428" font-family="${FONT}" font-size="40" fill="${MUTED}">Snap a receipt. See what you can write off.</text>
</svg>
`;

const publicDir = path.join(import.meta.dirname, "..", "public");
mkdirSync(publicDir, { recursive: true });

function png(svg: string, width: number) {
	return new Resvg(svg, {
		fitTo: { mode: "width", value: width },
		font: { loadSystemFonts: true },
	})
		.render()
		.asPng();
}

const touchSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">${tile(180)}</svg>`;
// iOS rounds the corners itself, so the touch icon is a full-bleed square.
const squareSvg = (size: number) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${tile(size, 0, 0, 0)}</svg>`;

writeFileSync(path.join(publicDir, "favicon.svg"), favicon);
writeFileSync(path.join(publicDir, "og.svg"), share);
writeFileSync(path.join(publicDir, "og.png"), png(share, 1200));
writeFileSync(
	path.join(publicDir, "apple-touch-icon.png"),
	png(squareSvg(180), 180),
);
writeFileSync(path.join(publicDir, "icon-192.png"), png(touchSvg, 192));
writeFileSync(path.join(publicDir, "icon-512.png"), png(touchSvg, 512));
console.log("Wrote favicon.svg, og.svg, og.png and touch icons to", publicDir);
