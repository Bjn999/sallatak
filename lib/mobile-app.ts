export interface MobileAppReleaseConfig {
  version: string;
  arm64_url: string;
  armeabi_url: string;
  universal_url: string;
  release_notes: string;
  force_update: boolean;
  updated_at?: string | null;
}

const DEFAULT_R2_BASE =
  "https://pub-dd78c5097514478b997101b883920d36.r2.dev";

export const DEFAULT_MOBILE_APP_RELEASE: MobileAppReleaseConfig = {
  version: "1.0.0",
  arm64_url: `${DEFAULT_R2_BASE}/sallatak-arm64.apk`,
  armeabi_url: `${DEFAULT_R2_BASE}/sallatak-armeabi-v7a.apk`,
  universal_url: `${DEFAULT_R2_BASE}/sallatak-universal.apk`,
  release_notes:
    "أنشئ متجرك الإلكتروني وأدر منتجاتك وطلباتك وعملاءك بالكامل من جوالك بسهولة وسرعة.",
  force_update: false,
};

export function parseMobileAppReleaseConfig(
  raw: unknown
): MobileAppReleaseConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_MOBILE_APP_RELEASE };
  }
  const obj = raw as Record<string, unknown>;
  const pickStr = (key: keyof MobileAppReleaseConfig, fallback: string) => {
    const val = obj[key];
    return typeof val === "string" && val.trim() ? val.trim() : fallback;
  };

  return {
    version: pickStr("version", DEFAULT_MOBILE_APP_RELEASE.version),
    arm64_url: pickStr("arm64_url", DEFAULT_MOBILE_APP_RELEASE.arm64_url),
    armeabi_url: pickStr("armeabi_url", DEFAULT_MOBILE_APP_RELEASE.armeabi_url),
    universal_url: pickStr(
      "universal_url",
      DEFAULT_MOBILE_APP_RELEASE.universal_url
    ),
    release_notes: pickStr(
      "release_notes",
      DEFAULT_MOBILE_APP_RELEASE.release_notes
    ),
    force_update: obj.force_update === true,
    updated_at:
      typeof obj.updated_at === "string" ? obj.updated_at.trim() : null,
  };
}
