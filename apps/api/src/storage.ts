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
	put(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
	get(key: string): Promise<Uint8Array>;
	delete(key: string): Promise<void>;
};

export async function createS3Storage(config: Config): Promise<Storage> {
	const client = new S3Client({
		endpoint: config.S3_ENDPOINT,
		region: config.S3_REGION,
		forcePathStyle: config.S3_FORCE_PATH_STYLE,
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
		async put(key, bytes, mimeType) {
			await client.send(
				new PutObjectCommand({
					Bucket,
					Key: key,
					Body: bytes,
					ContentType: mimeType,
				}),
			);
		},
		async get(key) {
			const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
			if (!res.Body) throw new Error(`empty object ${key}`);
			return res.Body.transformToByteArray();
		},
		async delete(key) {
			await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
		},
	};
}
