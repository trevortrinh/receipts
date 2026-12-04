import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { SAMPLES, SAMPLES_PATH } from "./src/lib/samples";

const CASES = path.resolve(import.meta.dirname, "../../evals/cases");
const MIME = { png: "image/png", jpg: "image/jpeg" } as const;

const sampleBytes = (file: string) =>
	readFileSync(
		path.join(CASES, file.replace(/\.\w+$/, ""), `image${path.extname(file)}`),
	);

/** Serves the sample receipts from the eval cases, so the repo keeps one copy of each photo. */
function samples(): Plugin {
	return {
		name: "receipt-samples",
		configureServer(server) {
			server.middlewares.use(SAMPLES_PATH, (req, res, next) => {
				const file = SAMPLES.find((s) => `/${s.file}` === req.url)?.file;
				if (!file) return next();
				const ext = path.extname(file).slice(1) as keyof typeof MIME;
				res.setHeader("content-type", MIME[ext]);
				res.end(sampleBytes(file));
			});
		},
		generateBundle() {
			for (const { file } of SAMPLES)
				this.emitFile({
					type: "asset",
					fileName: SAMPLES_PATH.slice(1) + file,
					source: sampleBytes(file),
				});
		},
	};
}

export default defineConfig({
	plugins: [react(), tailwindcss(), samples()],
	resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
	server: {
		port: Number(process.env.WEB_PORT ?? 5173),
		proxy: { "/api": process.env.API_URL ?? "http://localhost:3000" },
	},
});
