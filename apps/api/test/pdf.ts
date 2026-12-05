import { deflateSync } from "node:zlib";

const esc = (text: string) => text.replace(/[\\()]/g, (c) => `\\${c}`);

/**
 * A text PDF with one page per entry of `pages`, each page a list of lines.
 * `encrypted` adds a standard security handler whose user password no one
 * knows, so a reader needs a password to open it.
 */
export function pdfBytes(
	pages: string[][],
	{ encrypted = false, size = [612, 792] as [number, number] } = {},
) {
	const objects: string[] = [];
	const add = (body: string) => objects.push(body);
	add("<< /Type /Catalog /Pages 2 0 R >>");
	const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
	add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
	add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
	const hex = (n: number) => "00".repeat(n);
	add(
		encrypted
			? `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${hex(32)}> /U <${hex(32)}> >>`
			: "<< >>",
	);
	for (const [i, lines] of pages.entries()) {
		const text = lines
			.map(
				(line, n) =>
					`BT /F1 14 Tf 60 ${size[1] - 80 - n * 24} Td (${esc(line)}) Tj ET`,
			)
			.join("\n");
		add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
		add(
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size[0]} ${size[1]}] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
		);
	}
	let out = "%PDF-1.4\n";
	const offsets = objects.map((body, i) => {
		const at = out.length;
		out += `${i + 1} 0 obj\n${body}\nendobj\n`;
		return at;
	});
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
	out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encrypted ? " /Encrypt 4 0 R /ID [<00><00>]" : ""} >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(out);
}

export const pdfFile = (bytes: Uint8Array, name = "invoice.pdf") =>
	new File([bytes], name, { type: "application/pdf" });

/**
 * A one-page PDF that is slow to render: a blank `side` by `side` image,
 * drawn `draws` times, which the reader decodes again on each draw. `tag`
 * makes the bytes, and so the upload, distinct.
 */
export function slowPdf({ side = 6000, draws = 20, tag = "" } = {}) {
	const image = deflateSync(Buffer.alloc(side * side * 3));
	const content = Array(draws)
		.fill("q 612 0 0 792 0 0 cm /Im0 Do Q")
		.join("\n");
	const objects: Buffer[] = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
		`<< /Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`,
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /XObject << /Im0 3 0 R >> >> >>",
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
	].map((body, i) =>
		Buffer.concat(
			i === 2
				? [Buffer.from(body), image, Buffer.from("\nendstream")]
				: [Buffer.from(body)],
		),
	);
	const parts = [Buffer.from(`%PDF-1.4\n%${tag}\n`)];
	let length = parts[0]?.length ?? 0;
	const offsets = objects.map((body, i) => {
		const at = length;
		const object = Buffer.concat([
			Buffer.from(`${i + 1} 0 obj\n`),
			body,
			Buffer.from("\nendobj\n"),
		]);
		parts.push(object);
		length += object.length;
		return at;
	});
	let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const at of offsets)
		tail += `${String(at).padStart(10, "0")} 00000 n \n`;
	tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
	parts.push(Buffer.from(tail));
	return new Uint8Array(Buffer.concat(parts));
}
