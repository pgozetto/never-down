import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

// Own variable names on purpose: AWS_* names clash with the hosting platform's.
let client: S3Client | undefined;
const s3 = () => (client ??= new S3Client({
  endpoint: env("STORAGE_ENDPOINT"), region: env("STORAGE_REGION"), forcePathStyle: true,
  credentials: { accessKeyId: env("STORAGE_KEY_ID"), secretAccessKey: env("STORAGE_SECRET") },
  requestChecksumCalculation: "WHEN_REQUIRED", // otherwise upload links carry the checksum of an empty file
}));
const at = (Key: string) => ({ Bucket: env("STORAGE_BUCKET"), Key });

/** The exact size is part of the signature, so the link cannot be used to store something bigger. */
export const uploadLink = (key: string, mime: string, size: number) =>
  getSignedUrl(s3(), new PutObjectCommand({ ...at(key), ContentType: mime, ContentLength: size }), { expiresIn: 3600 });
/** With `saveAs`, a browser that opens the link saves the file under that name. */
export const downloadLink = (key: string, seconds: number, saveAs?: string) =>
  getSignedUrl(s3(), new GetObjectCommand({ ...at(key), ResponseContentDisposition: saveAs && contentDisposition(saveAs) }), { expiresIn: seconds });
const contentDisposition = (name: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
export const putFile = (key: string, Body: Uint8Array, ContentType: string) => s3().send(new PutObjectCommand({ ...at(key), Body, ContentType }));
export const readFile = async (key: string) =>
  new Uint8Array(await (await s3().send(new GetObjectCommand(at(key)))).Body!.transformToByteArray());
export const removeFile = (key: string) => s3().send(new DeleteObjectCommand(at(key)));

export const writeNote = (key: string, Body: string) => s3().send(new PutObjectCommand({ ...at(key), Body, ContentType: "text/plain" }));
export const readNote = async (key: string) => (await s3().send(new GetObjectCommand(at(key)))).Body!.transformToString();
