// Creates the private bucket and lets the app's own page, and no other, send files to it.
import { CreateBucketCommand, HeadBucketCommand, PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const e = process.env;
const s3 = new S3Client({ endpoint: e.STORAGE_ENDPOINT, region: e.STORAGE_REGION, forcePathStyle: true,
  credentials: { accessKeyId: e.STORAGE_KEY_ID, secretAccessKey: e.STORAGE_SECRET } });
const Bucket = e.STORAGE_BUCKET;
for (let i = 0; ; i++) {
  try {
    await s3.send(new HeadBucketCommand({ Bucket })).catch((x) => {
      if (x.$metadata?.httpStatusCode !== 404) throw x;
      return s3.send(new CreateBucketCommand({ Bucket }));
    });
    break;
  } catch (x) {
    if (i >= 20) throw x;
    await new Promise((r) => setTimeout(r, 1000)); // still starting
  }
}
await s3.send(new PutBucketCorsCommand({ Bucket, CORSConfiguration: { CORSRules: [
  { AllowedOrigins: [e.APP_URL], AllowedMethods: ["GET", "HEAD", "PUT"], AllowedHeaders: ["*"] }] } }));
console.log("storage is ready");
