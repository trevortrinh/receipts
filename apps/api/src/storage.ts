import {
	CreateBucketCommand,
	DeleteObjectCommand,
	GetObjectCommand,
	HeadBucketCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import type { Config } from "./config";

export type Storage = {
	put(sha256: string, bytes: Uint8Array, mimeType: string): Promise<void>;
	get(sha256: string): Promise<Uint8Array>;
	delete(sha256: string): Promise<void>;
};

export async function createS3Storage(config: Config): Promise<Storage> {
	const client = new S3Client({
		endpoint: config.S3_ENDPOINT,
		region: config.S3_REGION,
		forcePathStyle: true,
		credentials: {
			accessKeyId: config.S3_ACCESS_KEY_ID,
			secretAccessKey: config.S3_SECRET_ACCESS_KEY,
		},
	});
	const Bucket = config.S3_BUCKET;

	try {
		await client.send(new HeadBucketCommand({ Bucket }));
	} catch {
		try {
			await client.send(new CreateBucketCommand({ Bucket }));
		} catch (err) {
			const name = (err as { name?: string }).name;
			if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists")
				throw err;
		}
	}

	return {
		async put(sha256, bytes, mimeType) {
			await client.send(
				new PutObjectCommand({
					Bucket,
					Key: sha256,
					Body: bytes,
					ContentType: mimeType,
				}),
			);
		},
		async get(sha256) {
			const res = await client.send(
				new GetObjectCommand({ Bucket, Key: sha256 }),
			);
			if (!res.Body) throw new Error(`empty object ${sha256}`);
			return res.Body.transformToByteArray();
		},
		async delete(sha256) {
			await client.send(new DeleteObjectCommand({ Bucket, Key: sha256 }));
		},
	};
}
