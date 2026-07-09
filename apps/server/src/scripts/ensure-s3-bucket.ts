/* eslint-disable no-console */
import 'dotenv/config';
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function createS3Client(): S3Client {
  return new S3Client({
    endpoint: requireEnv('S3_ENDPOINT'),
    region: requireEnv('S3_REGION'),
    credentials: {
      accessKeyId: requireEnv('S3_ACCESS_KEY'),
      secretAccessKey: requireEnv('S3_SECRET_KEY'),
    },
    forcePathStyle: true,
  });
}

async function main(): Promise<void> {
  const bucket = requireEnv('S3_BUCKET');
  const s3 = createS3Client();

  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`[s3:ensure-bucket] bucket already exists: ${bucket}`);
    return;
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`[s3:ensure-bucket] bucket created: ${bucket}`);
  }
}

main().catch((error: unknown) => {
  console.error('[s3:ensure-bucket] failed:', error);
  process.exit(1);
});
