import {
	bucket,
	defineRailway,
	github,
	postgres,
	preserve,
	project,
	ref,
	service,
	volume,
} from "railway/iac";

/**
 * The Railway project behind the README's Deploy on Railway button.
 *
 * Railway does not read this file when it deploys. `railway config plan` shows
 * how the file differs from the live project, and `railway config apply`
 * pushes the difference. The template people deploy from the button is a
 * snapshot of this project, edited in Railway's template editor.
 */
/** Railway's reference syntax, for a value that embeds a reference in a longer string. */
const railwayVar = (name: string) => `\${{${name}}}`;

export default defineRailway(() => {
	const REGION = "us-west2";
	const repo = (rootDirectory?: string) =>
		github("trevortrinh/receipts", {
			branch: "main",
			checkSuites: false,
			...(rootDirectory && { rootDirectory }),
		});
	// Each service finds its Dockerfile on its own. Railway still records the
	// builder it would use without one.
	const build = { buildEnvironment: "V3", builder: "RAILPACK" } as const;

	const db = postgres("Postgres", { region: REGION });
	db.deploy = { multiRegionConfig: { [REGION]: { numReplicas: 1 } } };
	db.networking = { privateNetworkEndpoint: "postgres" };
	const dbVolume = volume("postgres-volume", {
		alerts: { usage: { "100": {}, "80": {}, "95": {} } },
		allowOnlineResize: true,
		region: REGION,
		sizeMB: 5000,
	});

	const photos = bucket("photos", { region: "sjc" });

	const ocr = service("ocr", {
		source: repo("apps/ocr"),
		build,
		healthcheck: "/health",
		replicas: { [REGION]: 1 },
		env: { PORT: "8866", OCR_CONCURRENCY: "2", OCR_THREADS: "4" },
	});

	// The API, the worker, and the built web app in one container. Both roles
	// run migrations on startup, so one process avoids a race between two.
	const receipts = service("receipts", {
		source: repo(),
		build,
		healthcheck: "/api/health",
		replicas: { [REGION]: 1 },
		env: {
			ANTHROPIC_API_KEY: preserve(),
			RAILWAY_DOCKERFILE_PATH: "apps/api/Dockerfile",
			ROLE: "all",
			PORT: "3000",
			DATABASE_URL: db.env.DATABASE_URL,
			S3_ENDPOINT: ref(photos, "ENDPOINT"),
			S3_REGION: ref(photos, "REGION"),
			S3_BUCKET: ref(photos, "BUCKET"),
			S3_ACCESS_KEY_ID: ref(photos, "ACCESS_KEY_ID"),
			S3_SECRET_ACCESS_KEY: ref(photos, "SECRET_ACCESS_KEY"),
			// Railway buckets want the bucket name in the host, not the path.
			S3_FORCE_PATH_STYLE: "false",
			OCR_URL: `http://${railwayVar("ocr.RAILWAY_PRIVATE_DOMAIN")}:8866`,
			WEB_ORIGIN: `https://${railwayVar("RAILWAY_PUBLIC_DOMAIN")}`,
		},
	});

	return project("receipts", {
		variables: { managed: true },
		resources: [ocr, receipts, db, dbVolume, photos],
	});
});
