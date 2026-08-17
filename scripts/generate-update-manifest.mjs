/**
 * Builds `latest.json`, the manifest Tauri's updater fetches.
 *
 * `tauri build` signs the installers but can't write this file itself: the
 * manifest has to contain the final GitHub Release download URL, and the build
 * has no idea what tag the artifacts will eventually be published under. So we
 * assemble it afterwards from the version in tauri.conf.json plus the .sig
 * sitting next to the NSIS installer.
 *
 * Run after a signed build:  npm run generate-update-manifest
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "ayushkumar789/Orbit";
const BUNDLE = join(root, "src-tauri", "target", "release", "bundle");

const die = (msg) => {
  console.error(`\n  latest.json not written — ${msg}\n`);
  process.exit(1);
};

// Version comes from the config so future releases stay correct on their own.
const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
const { version, productName } = conf;
if (!version) die("no version field in src-tauri/tauri.conf.json");

// Windows updates go through the NSIS installer, not the .msi.
const installer = `${productName}_${version}_x64-setup.exe`;
const sigPath = join(BUNDLE, "nsis", `${installer}.sig`);

if (!existsSync(join(BUNDLE, "nsis", installer))) {
  die(
    `${installer} is missing.\n  Build first:  npm run tauri build\n` +
      `  (if the filename differs, the version in tauri.conf.json is out of sync)`,
  );
}
if (!existsSync(sigPath)) {
  die(
    `${installer}.sig is missing — that build wasn't signed.\n` +
      `  Set TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD, then rebuild.`,
  );
}

const signature = readFileSync(sigPath, "utf8").trim();
if (!signature) die(`${installer}.sig is empty`);

const manifest = {
  version,
  notes: "See the GitHub release for details.",
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature,
      // GitHub serves release assets at a predictable path; the tag must match.
      url: `https://github.com/${REPO}/releases/download/v${version}/${installer}`,
    },
  },
};

const out = join(BUNDLE, "latest.json");
writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`\n  latest.json written for v${version}`);
console.log(`    ${out}`);
console.log(`    url       ${manifest.platforms["windows-x86_64"].url}`);
console.log(`    signature ${signature.slice(0, 24)}… (${signature.length} chars)`);
console.log(`\n  Upload to the v${version} release: ${installer}, its .sig, and latest.json\n`);
