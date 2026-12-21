import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";
import {
	DeleteBucketCommand,
	DeleteObjectsCommand,
	ListObjectsV2Command,
	S3Client,
} from "@aws-sdk/client-s3";
import pg from "pg";

/**
 * Starts the stack the suite runs against: a scratch database and bucket on
 * the `just infra` services, the API with the fake extractor, and a Vite
 * server proxying to it, each on a free port. Returns the teardown.
 *
 * Every setting the API reads is passed explicitly, so values from `.env`
 * never point the suite at the real database, bucket or Claude.
 */

const ROOT = path.resolve(import.meta.dirname, "..");
const POSTGRES = new URL(
	process.env.E2E_POSTGRES_URL ??
		"postgres://receipts:receipts@localhost:5432/postgres",
);
const S3 = {
	endpoint: process.env.E2E_S3_ENDPOINT ?? "http://localhost:9000",
	region: "us-east-1",
	accessKeyId: process.env.E2E_S3_ACCESS_KEY_ID ?? "receipts",
	secretAccessKey: process.env.E2E_S3_SECRET_ACCESS_KEY ?? "receipts-secret",
};
/** Nothing listens here, so OCR and trace exports fail fast instead of reaching real services. */
const NOWHERE = "http://127.0.0.1:9";
const PREFIX = "receipts_e2e_";

const s3 = new S3Client({
	endpoint: S3.endpoint,
	region: S3.region,
	forcePathStyle: true,
	credentials: {
		accessKeyId: S3.accessKeyId,
		secretAccessKey: S3.secretAccessKey,
	},
});

const databaseUrl = (name: string) =>
	Object.assign(new URL(POSTGRES), { pathname: `/${name}` }).toString();
/** Bucket names allow no underscores. */
const bucketOf = (database: string) => database.replaceAll("_", "-");

async function withAdmin<T>(fn: (db: pg.Client) => Promise<T>) {
	const db = new pg.Client({ connectionString: POSTGRES.toString() });
	try {
		await db.connect();
	} catch (err) {
		throw new Error(
			`cannot reach Postgres at ${POSTGRES.host}. Start the services with \`just infra\`. (${err})`,
		);
	}
	try {
		return await fn(db);
	} finally {
		await db.end();
	}
}

async function dropBucket(bucket: string) {
	try {
		for (;;) {
			const listed = await s3.send(
				new ListObjectsV2Command({ Bucket: bucket }),
			);
			const keys = (listed.Contents ?? []).flatMap((o) =>
				o.Key ? [{ Key: o.Key }] : [],
			);
			if (keys.length === 0) break;
			await s3.send(
				new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }),
			);
		}
		await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
	} catch (err) {
		if ((err as { name?: string }).name !== "NoSuchBucket") throw err;
	}
}

async function dropScratch(database: string) {
	await withAdmin((db) =>
		db.query(`drop database if exists "${database}" with (force)`),
	);
	await dropBucket(bucketOf(database));
}

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
};

/** Scratch names carry the runner's pid, so a run that was killed leaves leftovers this removes. */
async function dropLeftovers() {
	const { rows } = await withAdmin((db) =>
		db.query<{ datname: string }>(
			"select datname from pg_database where datname like $1",
			[`${PREFIX}%`],
		),
	);
	for (const { datname } of rows) {
		const pid = Number(datname.slice(PREFIX.length).split("_")[0]);
		if (pid && !alive(pid)) await dropScratch(datname);
	}
}

function freePort() {
	return new Promise<number>((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

type Service = { child: ChildProcess; log: () => string };

function start(
	command: string,
	args: string[],
	cwd: string,
	env: NodeJS.ProcessEnv,
): Service {
	const lines: string[] = [];
	const child = spawn(command, args, {
		cwd,
		env: {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			TMPDIR: process.env.TMPDIR,
			...env,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	stopWithRunner(child);
	for (const stream of [child.stdout, child.stderr])
		stream?.on("data", (chunk: Buffer) => {
			lines.push(chunk.toString());
			if (lines.length > 200) lines.shift();
			if (process.env.E2E_LOGS) process.stderr.write(chunk);
		});
	return { child, log: () => lines.join("") };
}

/** Stops a service if the runner dies without running teardown. The next run drops the database and bucket. */
function stopWithRunner(child: ChildProcess) {
	spawn(
		"sh",
		[
			"-c",
			`while kill -0 ${process.pid} 2>/dev/null; do sleep 1; done; kill ${child.pid} 2>/dev/null`,
		],
		{ detached: true, stdio: "ignore" },
	).unref();
}

async function waitFor(url: string, service: Service, name: string) {
	const deadline = Date.now() + 60_000;
	while (Date.now() < deadline) {
		if (service.child.exitCode !== null)
			throw new Error(`${name} exited early:\n${service.log()}`);
		const ok = await fetch(url).then(
			(r) => r.ok,
			() => false,
		);
		if (ok) return;
		await new Promise((r) => setTimeout(r, 100));
	}
	throw new Error(
		`${name} did not answer ${url} within 60s:\n${service.log()}`,
	);
}

async function stop({ child }: Service) {
	if (child.exitCode !== null) return;
	const exited = new Promise((r) => child.once("exit", r));
	child.kill("SIGTERM");
	const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
	await exited;
	clearTimeout(timer);
}

/**
 * One scratch stack. `extractor` is merged over the API's settings: the suite
 * passes the fake extractor, the demo recorder passes real OCR and Claude.
 */
export async function startStack(
	extractor: NodeJS.ProcessEnv,
	options?: { skipWeb?: boolean },
) {
	await dropLeftovers();
	const database = `${PREFIX}${process.pid}_${randomBytes(3).toString("hex")}`;
	await withAdmin((db) => db.query(`create database "${database}"`));

	const services: Service[] = [];
	async function teardown() {
		for (const service of services.reverse()) await stop(service);
		await dropScratch(database);
	}

	try {
		const [apiPort, webPort] = await Promise.all([freePort(), freePort()]);
		const apiUrl = `http://127.0.0.1:${apiPort}`;
		const webUrl = `http://127.0.0.1:${webPort}`;
		const databaseURL = databaseUrl(database);

		const api = start(
			"bun",
			["--no-env-file", "src/main.ts"],
			path.join(ROOT, "apps/api"),
			{
				DATABASE_URL: databaseURL,
				S3_ENDPOINT: S3.endpoint,
				S3_REGION: S3.region,
				S3_BUCKET: bucketOf(database),
				S3_ACCESS_KEY_ID: S3.accessKeyId,
				S3_SECRET_ACCESS_KEY: S3.secretAccessKey,
				OTEL_EXPORTER_OTLP_ENDPOINT: NOWHERE,
				ROLE: "all",
				HOST: "127.0.0.1",
				PORT: String(apiPort),
				WEB_ORIGIN: webUrl,
				...extractor,
			},
		);
		services.push(api);
		await waitFor(`${apiUrl}/api/health`, api, "API");

		if (!options?.skipWeb) {
			const web = start(
				path.join(ROOT, "apps/web/node_modules/.bin/vite"),
				[
					"--config",
					path.join(ROOT, "e2e/vite.config.ts"),
					"--host",
					"127.0.0.1",
					"--port",
					String(webPort),
					"--strictPort",
				],
				path.join(ROOT, "apps/web"),
				{ E2E_API_URL: apiUrl },
			);
			services.push(web);
			await waitFor(webUrl, web, "Vite");
		}

		return { webUrl, webPort, apiUrl, databaseURL, teardown };
	} catch (err) {
		await teardown();
		throw err;
	}
}

export default async function globalSetup() {
	const stack = await startStack({ FAKE_EXTRACTOR: "1", OCR_URL: NOWHERE });
	process.env.E2E_BASE_URL = stack.webUrl;
	process.env.E2E_API_URL = stack.apiUrl;
	process.env.E2E_DATABASE_URL = stack.databaseURL;
	return stack.teardown;
}
