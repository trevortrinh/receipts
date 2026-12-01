// Rebuilds the favicon, touch icons and share image in public/.
// Run after changing the app name or the logo: bun run --filter @receipts/web og
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { APP_NAME } from "../src/lib/brand";

const INK = "#1c1917";
const PAPER = "#fafaf9";
const EVERGREEN = "#2f6b54";
const MUTED = "#57534e";

// Lucide receipt-text, drawn on a 24 grid.
const GLYPH = [
	"M13 16H8",
	"M14 8H8",
	"M16 12H8",
	"M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z",
];

/** The header's logo tile: an ink rounded square with a white receipt. */
function tile(size: number, x = 0, y = 0, tileFill = INK, glyph = "#ffffff") {
	const scale = (size * 0.58) / 24;
	const offset = (size - 24 * scale) / 2;
	return `<g transform="translate(${x} ${y})">
<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${tileFill}"/>
<g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="${glyph}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${GLYPH.map((d) => `<path d="${d}"/>`).join("")}</g>
</g>`;
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<title>${APP_NAME}</title>
<style>@media (prefers-color-scheme: dark){.tile{fill:${PAPER}}.glyph{stroke:${INK}}}</style>
<rect class="tile" width="32" height="32" rx="7" fill="${INK}"/>
<g transform="translate(6.4 6.4) scale(0.7733)" fill="none" class="glyph" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${GLYPH.map((d) => `<path d="${d}"/>`).join("")}</g>
</svg>
`;

const FONT = "Figtree, Helvetica Neue, Helvetica, Arial, sans-serif";

const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<title>${APP_NAME}</title>
<rect width="1200" height="630" fill="${PAPER}"/>
<rect x="0" y="618" width="1200" height="12" fill="${EVERGREEN}"/>
${tile(120, 96, 96)}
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
	`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${INK}"/>${tile(size, 0, 0, "none").replace(/rx="[^"]*"/, "")}</svg>`;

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
