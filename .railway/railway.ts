import {
	bucket,
	defineRailway,
	github,
	image,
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
 * Railway does not read this file when it deploys. `railway config apply`
 * builds the whole project from it, or pushes the difference to a project
 * that exists, and `railway config plan` shows that difference first. The
 * template people deploy from the button is a snapshot of a project built
 * from this file alone, made with `railway templates create`.
 *
 * That snapshot drops the value of every variable written as plain text, and
 * each one has to be typed again in Railway's template editor. So the file
 * keeps only four: the three ports and the path of the API's Dockerfile.
 * Everything else is a reference, a generated secret, or a default in the
 * image.
 */
/** Railway's reference syntax, for a value that embeds a reference in a longer string. */
const railwayVar = (name: string) => `\${{${name}}}`;

/**
 * A random value Railway makes once, when it creates the variable, and a
 * template makes again for each project deployed from it. Hex always holds the
 * digit and the lowercase letter Phoenix requires of its secrets.
 *
 * `type: "literal"` keeps `generator` at the top level of the value, where
 * `railway config plan` looks for it to see that the variable already holds a
 * value from the same generator. Without it the plan wraps the object, misses
 * the generator, and plans a set that would make a new value on every apply.
 */
const generatedSecret = (length: number) =>
	({
		type: "literal",
		generator: railwayVar(`secret(${length}, "abcdef0123456789")`),
	}) as const;

export default defineRailway(() => {
	const REGION = "us-west2";
	const repo = (rootDirectory?: string) =>
		github("trevortrinh/receipts", {
			branch: "main",
			checkSuites: false,
			...(rootDirectory && { rootDirectory }),
		});
	// `ocr worker` finds its Dockerfile on its own. Railway still records the builder
	// it would use without one.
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

	const ocr = service("ocr worker", {
		source: repo("apps/ocr"),
		build,
		healthcheck: "/health",
		replicas: { [REGION]: 1 },
		// Railway health-checks the port named here.
		env: { PORT: "8866" },
	});

	// Traces of every request, job, and Claude call (apps/api/src/telemetry.ts).
	// They hold each receipt's OCR text and extracted fields on a public domain,
	// so auth stays on: the image listens on `::`, and Phoenix turns auth on for
	// any address that is not loopback. The generated admin password keeps the
	// first visitor from signing in as admin/admin and claiming the account.
	// `web server` exports with PHOENIX_ADMIN_SECRET as its bearer token, so
	// nobody has to make an API key in Phoenix's UI.
	const phoenixVolume = volume("phoenix-volume", {
		allowOnlineResize: true,
		region: REGION,
		sizeMB: 5000,
	});
	const phoenix = service("phoenix", {
		source: image("arizephoenix/phoenix:version-22.1.0"),
		healthcheck: "/healthz",
		networking: { serviceDomains: { "<hasDomain>": { port: 6006 } } },
		replicas: { [REGION]: 1 },
		volumeMounts: { "/root/.phoenix": phoenixVolume },
		env: {
			// Railway health-checks the port named here.
			PORT: "6006",
			PHOENIX_SECRET: generatedSecret(64),
			PHOENIX_ADMIN_SECRET: generatedSecret(64),
			PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD: generatedSecret(24),
		},
	});

	// The API, the worker, and the built web app in one container. Both roles
	// run migrations on startup, so one process avoids a race between two.
	const web = service("web server", {
		source: repo(),
		build: {
			...build,
			builder: "DOCKERFILE",
			dockerfilePath: "apps/api/Dockerfile",
		},
		healthcheck: "/api/health",
		// A generated public domain.
		networking: { serviceDomains: { "<hasDomain>": { port: 3000 } } },
		replicas: { [REGION]: 1 },
		env: {
			ANTHROPIC_API_KEY: preserve(),
			// The same path as the build setting above. A template keeps no build
			// settings, so the template needs the variable. A railway.toml at the
			// repository root would apply to `ocr worker` as well.
			RAILWAY_DOCKERFILE_PATH: "apps/api/Dockerfile",
			PORT: "3000",
			DATABASE_URL: db.env.DATABASE_URL,
			S3_ENDPOINT: ref(photos, "ENDPOINT"),
			S3_REGION: ref(photos, "REGION"),
			S3_BUCKET: ref(photos, "BUCKET"),
			S3_ACCESS_KEY_ID: ref(photos, "ACCESS_KEY_ID"),
			S3_SECRET_ACCESS_KEY: ref(photos, "SECRET_ACCESS_KEY"),
			// Railway quotes a service name that has a space in it.
			OCR_URL: `http://${railwayVar('"ocr worker".RAILWAY_PRIVATE_DOMAIN')}:8866`,
			WEB_ORIGIN: `https://${railwayVar("RAILWAY_PUBLIC_DOMAIN")}`,
			OTEL_EXPORTER_OTLP_ENDPOINT: `http://${railwayVar("phoenix.RAILWAY_PRIVATE_DOMAIN")}:6006`,
			PHOENIX_API_KEY: phoenix.env.PHOENIX_ADMIN_SECRET,
			PHOENIX_URL: `https://${railwayVar("phoenix.RAILWAY_PUBLIC_DOMAIN")}`,
		},
	});

	return project("receipts", {
		variables: { managed: true },
		resources: [ocr, web, db, dbVolume, photos, phoenix, phoenixVolume],
	});
});
