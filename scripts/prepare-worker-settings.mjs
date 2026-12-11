import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const customSettingsPath = path.resolve(rootDir, "settings.json");
const sampleSettingsPath = path.resolve(rootDir, "settings.sample.json");
const outputDir = path.resolve(rootDir, ".wrangler");
const outputPath = path.resolve(outputDir, "resolved-settings.json");

const sourcePath = fs.existsSync(customSettingsPath)
  ? customSettingsPath
  : sampleSettingsPath;

if (!fs.existsSync(sourcePath)) {
  throw new Error(
    `Settings file not found: neither ${customSettingsPath} nor ${sampleSettingsPath} exists.`,
  );
}

fs.mkdirSync(outputDir, { recursive: true });
fs.copyFileSync(sourcePath, outputPath);
console.log(
  `[settings] Using ${path.basename(sourcePath)} -> ${path.relative(rootDir, outputPath)}`,
);
