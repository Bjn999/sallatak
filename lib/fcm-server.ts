import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export interface MobilePushTokenRow {
  id: string;
  fcm_token: string;
}

export interface FcmPushMessage {
  title: string;
  body: string;
  url: string;
  tag?: string;
  type?: string;
}

interface FirebaseServiceCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function readFirebaseCredentials(): FirebaseServiceCredentials | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id.trim(),
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, "\n"),
        };
      }
    } catch {
      // fallback to individual env vars
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKeyRaw = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (!projectId || !clientEmail || !privateKeyRaw) {
    return null;
  }

  return {
    projectId,
    clientEmail,
    privateKey: privateKeyRaw.replace(/\\n/g, "\n"),
  };
}

export function isFcmServerConfigured(): boolean {
  return Boolean(
    readFirebaseCredentials() &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function getGoogleAccessToken(
  creds: FirebaseServiceCredentials
): Promise<string | null> {
  const nowMs = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAtMs - nowMs > 60_000) {
    return cachedAccessToken.token;
  }

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    console.error("FCM OAuth2 token error:", tokenRes.status, errText);
    return null;
  }

  const data = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) return null;

  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: nowMs + (Number(data.expires_in ?? 3600) - 120) * 1000,
  };
  return data.access_token;
}

export async function sendFcmToTokens(
  tokens: MobilePushTokenRow[],
  message: FcmPushMessage
): Promise<{ sent: number; failed: number; removed: number }> {
  const creds = readFirebaseCredentials();
  if (!tokens.length || !creds) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const accessToken = await getGoogleAccessToken(creds);
  if (!accessToken) {
    return { sent: 0, failed: tokens.length, removed: 0 };
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${creds.projectId}/messages:send`;
  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.allSettled(
    tokens.map(async (row) => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: row.fcm_token,
              notification: {
                title: message.title,
                body: message.body,
              },
              data: {
                url: message.url,
                tag: message.tag || "sallatak-alert",
                type: message.type || "general",
                title: message.title,
                body: message.body,
              },
              android: {
                priority: "HIGH",
                ttl: "43200s",
                notification: {
                  channel_id: "sallatak_alerts",
                  sound: "default",
                  color: "#059669",
                  tag: message.tag || "sallatak-alert",
                  click_action: "FLUTTER_NOTIFICATION_CLICK",
                },
              },
            },
          }),
        });

        if (res.ok) {
          sent += 1;
          return;
        }

        failed += 1;
        const errBody = await res.text().catch(() => "");
        if (
          res.status === 404 ||
          errBody.includes("UNREGISTERED") ||
          errBody.includes("registration-token-not-registered")
        ) {
          staleIds.push(row.id);
        } else {
          console.error("FCM send failed:", res.status, errBody);
        }
      } catch (err) {
        failed += 1;
        console.error("FCM network error:", err);
      }
    })
  );

  if (staleIds.length > 0) {
    const adminDb = createAdminClient();
    if (adminDb) {
      await adminDb.from("mobile_push_tokens").delete().in("id", staleIds);
    }
  }

  return { sent, failed, removed: staleIds.length };
}
