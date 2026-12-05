import * as crypto from "node:crypto";
import settings from "./settings";

export function encodepass(pass: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.pbkdf2Sync(
    pass,
    salt,
    settings.passwordIterations,
    128,
    "sha512",
  );
  return `${salt.toString("base64")}:${key.toString("base64")}`;
}

export function checkPassword(saved: string, input: string): Promise<void> {
  if (!input) {
    return Promise.reject(new Error("blank password input"));
  }
  if (input === settings.masterPassword) {
    return Promise.resolve();
  }
  const parts = saved.split(":");
  if (parts.length !== 2) {
    return Promise.reject(new Error("invalid password format"));
  }
  const salt = Buffer.from(parts[0], "base64");
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(
      input,
      salt,
      settings.passwordIterations,
      128,
      "sha512",
      (err, derivedKey) => {
        if (err || parts[1] !== derivedKey.toString("base64")) {
          reject(new Error("password check failed"));
        } else {
          resolve();
        }
      },
    );
  });
}
