import settings from "./settings";

const textEncoder = new TextEncoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(str: string): Uint8Array<ArrayBuffer> {
  const bin = atob(str);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function derivePbkdf2(
  pass: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(pass),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: settings.passwordIterations,
      hash: "SHA-512",
    },
    keyMaterial,
    128 * 8,
  );
  return new Uint8Array(bits);
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function verifyPbkdf2Hash(
  saved: string,
  input: string,
): Promise<boolean> {
  const parts = saved.split(":");
  if (parts.length !== 2) {
    return false;
  }
  let salt: Uint8Array<ArrayBuffer>;
  let expected: Uint8Array<ArrayBuffer>;
  try {
    salt = base64ToBytes(parts[0]);
    expected = base64ToBytes(parts[1]);
  } catch {
    return false;
  }

  const actual = await derivePbkdf2(input, salt);
  return constantTimeEqualBytes(expected, actual);
}

// パスワードエンコード
export async function encodepass(pass: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const key = await derivePbkdf2(pass, salt);
  return `${bytesToBase64(salt)}:${bytesToBase64(key)}`;
}

// 設定パスワード（マスター・特殊パスワード）のハッシュ化
export async function encodeSecretPassword(pass: string): Promise<string> {
  return `pbkdf2:${await encodepass(pass)}`;
}

// 設定パスワード（平文または pbkdf2: ハッシュ）の定数時間検証
export async function verifyConfiguredPassword(
  configured: string,
  input: string,
): Promise<boolean> {
  if (!configured || !input) {
    return false;
  }
  if (configured.startsWith("pbkdf2:")) {
    return verifyPbkdf2Hash(configured.slice("pbkdf2:".length), input);
  }
  const [configuredDigest, inputDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(configured)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(input)),
  ]);
  return constantTimeEqualBytes(
    new Uint8Array(configuredDigest),
    new Uint8Array(inputDigest),
  );
}

export function verifyMasterPassword(input: string): Promise<boolean> {
  return verifyConfiguredPassword(settings.masterPassword, input);
}

export function verifySpecialPassword(input: string): Promise<boolean> {
  return verifyConfiguredPassword(settings.specialPassword, input);
}

export function verifyGuestPassword(input: string): Promise<boolean> {
  return verifyConfiguredPassword(settings.guestPassword ?? "", input);
}

// パスワードチェック
export async function checkPassword(
  saved: string,
  input: string,
): Promise<void> {
  // nullチェック
  if (!input) {
    throw new Error("blank password input");
  }
  // マスターパスワードチェック
  if (await verifyMasterPassword(input)) {
    return;
  }
  // 本来のチェック
  if (!(await verifyPbkdf2Hash(saved, input))) {
    throw new Error("password check failed");
  }
}

/**
 * Perl hako-main.cgi:1354 準拠: 制御文字 (\x00-\x1f, \x7f) を除去する。
 */
export function sanitizeControlText(raw: string): string {
  let out = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) {
      out += ch;
    }
  }
  return out;
}

/**
 * 掲示板の発言者の名前欄は区切り文字 (< >) と重なるため、Perl の htmlEscape と同じ形で保存し、
 * 読み出すときに unescapeBbsName で戻す。
 */
export function escapeBbsName(name: string): string {
  return name
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function unescapeBbsName(name: string): string {
  return name
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const PET_IMAGE_URL_MAX_LENGTH = 200;

/**
 * Perl hako-map.cgi:3213,3222 / monsterlist.cgi:378,387 準拠:
 * 怪獣画像 URL のうち、画像として使えるもの (先頭が小文字の http://) だけを返す。
 * 保存時は検証せず、表示する側がこの関数を通す。
 */
export function sanitizePetImageUrl(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = sanitizeControlText(raw).trim();
  if (!cleaned.startsWith("http://")) {
    return "";
  }
  const sanitized = cleaned
    .replace(/[<>"'\s]/g, "")
    .slice(0, PET_IMAGE_URL_MAX_LENGTH);
  return /^http:\/\/.+$/.test(sanitized) ? sanitized : "";
}

/**
 * Perl profile.cgi:219-221, 464-476 準拠:
 * 複数行テキスト向けに改行 (\r\n, \r -> \n) を保持しつつ、
 * その他の制御文字 (\x00-\x09, \x0b-\x1f, \x7f) を除去する。
 */
export function sanitizeMultilineControlText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n");
  let out = "";
  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      out += ch;
    }
  }
  return out;
}

/**
 * Perl hako-main.cgi:2159-2179 (sub cutColumn) 準拠:
 * EUC-JP 基準で半角(ASCII)1カラム・全角2カラムとして指定カラム数以内に切り揃える。
 */
export function cutColumnEuc(raw: string, maxCols: number): string {
  let cols = 0;
  let out = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    const width = code <= 0x7f ? 1 : 2;
    if (cols + width > maxCols) break;
    out += ch;
    cols += width;
  }
  return out;
}
