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

// パスワードエンコード
export async function encodepass(pass: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const key = await derivePbkdf2(pass, salt);
  return `${bytesToBase64(salt)}:${bytesToBase64(key)}`;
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
  if (input === settings.masterPassword) {
    return;
  }
  // 本来のチェック
  const parts = saved.split(":");
  if (parts.length !== 2) {
    throw new Error("invalid password format");
  }
  let salt: Uint8Array<ArrayBuffer>;
  let expected: Uint8Array<ArrayBuffer>;
  try {
    salt = base64ToBytes(parts[0]);
    expected = base64ToBytes(parts[1]);
  } catch {
    throw new Error("invalid password format");
  }

  const actual = await derivePbkdf2(input, salt);
  if (actual.length !== expected.length) {
    throw new Error("password check failed");
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected[i] ^ actual[i];
  }
  if (diff !== 0) {
    throw new Error("password check failed");
  }
}
