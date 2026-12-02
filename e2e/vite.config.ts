import path from "node:path";
import web from "../apps/web/vite.config";

const api = process.env.E2E_API_URL;
if (!api)
	throw new Error("E2E_API_URL is not set. Run the suite with `just e2e`.");

// The app's own config, pointed at the suite's API. A separate cache keeps
// this server's dependency optimizer from reloading the dev server on 5173.
export default {
	...web,
	cacheDir: path.join(import.meta.dirname, "node_modules/.vite"),
	server: { ...web.server, proxy: { "/api": api } },
};
