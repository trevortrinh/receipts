import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Context } from "hono";

const HASHED_ASSET = "public, max-age=31536000, immutable";

/**
 * Allows the page's own files and the inline scripts it ships. Styles also
 * allow inline, because Radix dialogs and motion add style elements at run
 * time.
 */
function contentSecurityPolicy(html: string) {
	const inlineScripts = [
		...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g),
	].map(
		([, body]) =>
			`'sha256-${createHash("sha256")
				.update(body ?? "")
				.digest("base64")}'`,
	);
	return [
		"default-src 'self'",
		`script-src 'self' ${inlineScripts.join(" ")}`.trim(),
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self'",
		"font-src 'self'",
		"connect-src 'self'",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}

/**
 * Serves the built web app. A page route gets index.html. A missing file,
 * meaning any path under /assets/ or with an extension, gets 404.
 */
export function webHandler(webDist: string) {
	const root = resolve(webDist);
	const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
	const indexHtml = join(root, "index.html");
	const pageHeaders = {
		"content-type": "text/html; charset=utf-8",
		"cache-control": "no-cache",
		"content-security-policy": contentSecurityPolicy(
			readFileSync(indexHtml, "utf8"),
		),
		"x-frame-options": "DENY",
		"referrer-policy": "strict-origin-when-cross-origin",
	};
	const page = () =>
		new Response(Bun.file(indexHtml), { headers: pageHeaders });

	return (c: Context) => {
		const rel = normalize(c.req.path).replace(/^(\.\.[/\\])+/, "");
		const candidate = join(root, rel);
		if (
			(candidate === root || candidate.startsWith(rootPrefix)) &&
			existsSync(candidate) &&
			statSync(candidate).isFile()
		) {
			if (candidate === indexHtml) return page();
			return new Response(
				Bun.file(candidate),
				rel.startsWith("/assets/")
					? { headers: { "cache-control": HASHED_ASSET } }
					: undefined,
			);
		}
		if (rel.startsWith("/assets/") || extname(rel) !== "")
			return c.text("not found", 404);
		return page();
	};
}
