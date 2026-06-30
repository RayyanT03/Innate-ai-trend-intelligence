import crypto from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

interface ObjectStorageConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
}

export interface UploadedObject {
  key: string;
  publicUrl: string;
  storage: "local" | "object";
}

function trimSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, "");
}

function getUploadStorageMode(): "local" | "object" {
  return process.env.HUB_UPLOAD_STORAGE === "object" ? "object" : "local";
}

function getObjectStorageConfig(): ObjectStorageConfig | null {
  const endpoint = process.env.HUB_UPLOAD_ENDPOINT;
  const bucket = process.env.HUB_UPLOAD_BUCKET;
  const region = process.env.HUB_UPLOAD_REGION || "auto";
  const accessKeyId = process.env.HUB_UPLOAD_ACCESS_KEY_ID;
  const secretAccessKey = process.env.HUB_UPLOAD_SECRET_ACCESS_KEY;
  const publicBaseUrl = process.env.HUB_UPLOAD_PUBLIC_BASE_URL;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
    return null;
  }
  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl: publicBaseUrl.replace(/\/+$/, ""),
  };
}

export function buildTrendUploadKey(args: {
  userId: string;
  hub: "home" | "beauty";
  sectionId: string;
  cardId: string;
  filename: string;
}): string {
  const ext = path.extname(args.filename).toLowerCase() || ".jpg";
  const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
  return [
    "trend-images",
    safeUploadSegment(args.userId),
    args.hub,
    safeUploadSegment(args.sectionId),
    safeUploadSegment(args.cardId),
    `${crypto.randomUUID()}${safeExt}`,
  ].join("/");
}

export function buildDeepDivePhotoUploadKey(args: {
  userId: string;
  category: "home" | "beauty";
  slug: string;
  filename: string;
}): string {
  const ext = path.extname(args.filename).toLowerCase() || ".jpg";
  const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
  return [
    "deep-dive-photos",
    safeUploadSegment(args.userId),
    args.category,
    safeUploadSegment(args.slug),
    `${crypto.randomUUID()}${safeExt}`,
  ].join("/");
}

/** Public URL prefixes that uploaded images are allowed to use. */
export function getUploadPublicUrlPrefixes(): string[] {
  const prefixes = [getLocalUploadPublicBasePath()];
  const objectBase = process.env.HUB_UPLOAD_PUBLIC_BASE_URL;
  if (objectBase) {
    prefixes.push(objectBase.replace(/\/+$/, ""));
  }
  return prefixes;
}

/** True when a URL points at our own upload storage (local or object). */
export function isFirstPartyUploadUrl(url: string): boolean {
  return getUploadPublicUrlPrefixes().some((prefix) => url.startsWith(prefix));
}

export async function uploadTrendObject(args: {
  key: string;
  body: Buffer;
  contentType: string;
}): Promise<UploadedObject> {
  if (getUploadStorageMode() === "local") {
    return uploadTrendObjectToLocalDisk(args);
  }

  const config = getObjectStorageConfig();
  if (!config) {
    throw new Error(
      "Hub upload storage is not configured. Set HUB_UPLOAD_ENDPOINT, HUB_UPLOAD_BUCKET, HUB_UPLOAD_ACCESS_KEY_ID, HUB_UPLOAD_SECRET_ACCESS_KEY, and HUB_UPLOAD_PUBLIC_BASE_URL."
    );
  }

  const url = new URL(
    `${config.endpoint}/${trimSlashes(config.bucket)}/${args.key}`
  );
  const now = new Date();
  const amzDate = toAmzDate(now);
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(args.body);
  const host = url.host;
  const canonicalUri = url.pathname
    .split("/")
    .map((part) => encodeURIComponent(decodeURIComponent(part)))
    .join("/");
  const canonicalHeaders = [
    `content-type:${args.contentType}`,
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ].join("\n");
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    `${canonicalHeaders}\n`,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = getSignatureKey(config.secretAccessKey, dateStamp, config.region);
  const signature = hmacHex(signingKey, stringToSign);
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const uploadBody = new Uint8Array(args.body.byteLength);
  uploadBody.set(args.body);
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: authorization,
      "Content-Type": args.contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
    body: uploadBody.buffer,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Object upload failed (${response.status}): ${text.slice(0, 240)}`);
  }

  return {
    key: args.key,
    publicUrl: `${config.publicBaseUrl}/${args.key}`,
    storage: "object",
  };
}

export function getLocalUploadRoot(): string {
  return path.resolve(
    process.env.HUB_UPLOAD_LOCAL_DIR || path.join(process.cwd(), "data", "uploads")
  );
}

export function getLocalUploadPublicBasePath(): string {
  const configured = process.env.HUB_UPLOAD_LOCAL_PUBLIC_BASE_PATH || "/uploads";
  return `/${trimSlashes(configured)}`;
}

export function getLocalUploadFilePath(key: string): string {
  if (!key || key.includes("\0")) {
    throw new Error("Invalid upload key");
  }

  const normalized = path.posix.normalize(key).replace(/^\/+/, "");
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    path.isAbsolute(normalized)
  ) {
    throw new Error("Invalid upload key");
  }

  const root = getLocalUploadRoot();
  const filePath = path.resolve(root, ...normalized.split("/"));
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid upload key");
  }
  return filePath;
}

async function uploadTrendObjectToLocalDisk(args: {
  key: string;
  body: Buffer;
  contentType: string;
}): Promise<UploadedObject> {
  const filePath = getLocalUploadFilePath(args.key);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, args.body);

  return {
    key: args.key,
    publicUrl: `${getLocalUploadPublicBasePath()}/${args.key}`,
    storage: "local",
  };
}

function safeUploadSegment(value: string): string {
  const safe = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
  return safe || "unknown";
}

function toAmzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function sha256Hex(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac("sha256", key).update(value).digest();
}

function hmacHex(key: Buffer, value: string): string {
  return crypto.createHmac("sha256", key).update(value).digest("hex");
}

function getSignatureKey(secret: string, dateStamp: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}
