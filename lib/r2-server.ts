import crypto from "node:crypto";

export interface R2ServerConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
  legacyPublicBaseUrls: string[];
}

function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\/+$/, "");
}

export function readR2ServerConfig(): R2ServerConfig | null {
  const accountId = (process.env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || "").trim();
  const bucketName = (process.env.R2_BUCKET_NAME || "").trim();
  const publicBaseUrl = normalizeBaseUrl(
    process.env.R2_PUBLIC_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_URL
  );

  if (
    !accountId ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    !publicBaseUrl
  ) {
    return null;
  }

  const legacyRaw = (process.env.R2_LEGACY_PUBLIC_URLS || "").trim();
  const legacyPublicBaseUrls = legacyRaw
    ? legacyRaw
        .split(",")
        .map((s) => normalizeBaseUrl(s))
        .filter(Boolean)
    : [];

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
    legacyPublicBaseUrls,
  };
}

export function isR2ServerConfigured(): boolean {
  return readR2ServerConfig() !== null;
}

function sha256Hex(data: string): string {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function getSignatureKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(path: string): string {
  return path
    .split("/")
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeRfc3986(seg))
    .join("/");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

/**
 * Generates an AWS SigV4 Presigned PUT URL for Cloudflare R2 (zero dependencies).
 */
export function createR2PresignedPutUrl({
  key,
  expiresInSeconds = 120,
}: {
  key: string;
  expiresInSeconds?: number;
}): { uploadUrl: string; publicUrl: string; key: string } {
  const cfg = readR2ServerConfig();
  if (!cfg) {
    throw new Error("إعدادات Cloudflare R2 غير مهيأة على الخادم.");
  }

  const cleanKey = key.replace(/^\/+/, "");
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const region = "auto";
  const service = "s3";
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${encodeRfc3986(cfg.bucketName)}/${encodeS3Path(cleanKey)}`;

  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(Math.max(30, Math.min(expiresInSeconds, 600)))],
    ["X-Amz-SignedHeaders", "host"],
  ];

  queryParams.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = "host";
  const payloadHash = "UNSIGNED-PAYLOAD";

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = getSignatureKey(
    cfg.secretAccessKey,
    dateStamp,
    region,
    service
  );
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign, "utf8")
    .digest("hex");

  const uploadUrl = `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  const publicUrl = `${cfg.publicBaseUrl}/${cleanKey}`;

  return { uploadUrl, publicUrl, key: cleanKey };
}

/**
 * Deletes one or more object keys from Cloudflare R2 using SigV4 header signing.
 */
export async function deleteR2Objects(
  keys: string[]
): Promise<{ deleted: number; failed: number }> {
  const cfg = readR2ServerConfig();
  if (!cfg || keys.length === 0) {
    return { deleted: 0, failed: 0 };
  }

  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const region = "auto";
  const service = "s3";
  let deleted = 0;
  let failed = 0;

  await Promise.allSettled(
    keys.map(async (rawKey) => {
      const cleanKey = rawKey.replace(/^\/+/, "");
      if (!cleanKey) return;

      const { amzDate, dateStamp } = formatAmzDate(new Date());
      const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
      const canonicalUri = `/${encodeRfc3986(cfg.bucketName)}/${encodeS3Path(cleanKey)}`;
      const payloadHash = "UNSIGNED-PAYLOAD";

      const canonicalHeaders =
        `host:${host}\n` +
        `x-amz-content-sha256:${payloadHash}\n` +
        `x-amz-date:${amzDate}\n`;
      const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

      const canonicalRequest = [
        "DELETE",
        canonicalUri,
        "",
        canonicalHeaders,
        signedHeaders,
        payloadHash,
      ].join("\n");

      const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
      ].join("\n");

      const signingKey = getSignatureKey(
        cfg.secretAccessKey,
        dateStamp,
        region,
        service
      );
      const signature = crypto
        .createHmac("sha256", signingKey)
        .update(stringToSign, "utf8")
        .digest("hex");

      const authHeader =
        `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`;

      const res = await fetch(`https://${host}${canonicalUri}`, {
        method: "DELETE",
        headers: {
          "x-amz-content-sha256": payloadHash,
          "x-amz-date": amzDate,
          Authorization: authHeader,
        },
      });

      if (res.ok || res.status === 204 || res.status === 404) {
        deleted += 1;
      } else {
        failed += 1;
      }
    })
  );

  return { deleted, failed };
}

/**
 * Extracts the R2 object key from a public URL matching the active or legacy R2 public domains.
 */
export function extractR2KeyFromPublicUrl(url: string): string | null {
  const cfg = readR2ServerConfig();
  if (!cfg || !url) return null;

  const trimmed = url.trim();
  const candidates = [cfg.publicBaseUrl, ...cfg.legacyPublicBaseUrls];

  for (const base of candidates) {
    const prefix = `${base}/`;
    if (trimmed.startsWith(prefix)) {
      const rawKey = trimmed.slice(prefix.length).split("?")[0];
      if (!rawKey) return null;
      try {
        return decodeURIComponent(rawKey);
      } catch {
        return rawKey;
      }
    }
  }

  return null;
}
