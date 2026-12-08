// Packt das Release-Archiv release/heypi-<version>.tar.gz (vorher: npm run build).
// Inhalt: server/heypi-server.mjs, server/heypi-lautstaerke.mjs, web/, LICENSE, README.md, THIRD-PARTY-LICENSES.txt, VERSION
// und – sobald vorhanden – deploy/ mit den Dateien für die Einrichtung auf dem Pi.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const tag = process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME;
if (tag?.startsWith("v") && tag !== `v${version}`) {
  throw new Error(`Tag ${tag} passt nicht zur Version ${version} in package.json.`);
}

const name = `heypi-${version}`;
const releaseDir = join(root, "release");
const stage = join(releaseDir, name);
const serverDist = join(root, "packages", "server", "dist");
const webDist = join(root, "packages", "web", "dist");
for (const required of [join(serverDist, "heypi-server.mjs"), join(serverDist, "heypi-lautstaerke.mjs"), join(webDist, "index.html")]) {
  if (!existsSync(required)) throw new Error(`${required} fehlt – zuerst npm run build.`);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "server"), { recursive: true });
cpSync(join(serverDist, "heypi-server.mjs"), join(stage, "server", "heypi-server.mjs"));
cpSync(join(serverDist, "heypi-lautstaerke.mjs"), join(stage, "server", "heypi-lautstaerke.mjs"));
cpSync(join(serverDist, "THIRD-PARTY-LICENSES.txt"), join(stage, "THIRD-PARTY-LICENSES.txt"));
cpSync(webDist, join(stage, "web"), { recursive: true });
for (const file of ["LICENSE", "README.md"]) cpSync(join(root, file), join(stage, file));
if (existsSync(join(root, "deploy"))) cpSync(join(root, "deploy"), join(stage, "deploy"), { recursive: true });
writeFileSync(join(stage, "VERSION"), `${version}\n`);

const archive = `${name}.tar.gz`;
execFileSync("tar", ["--owner=0", "--group=0", "-czf", join(releaseDir, archive), "-C", releaseDir, name]);
const sha256 = createHash("sha256").update(readFileSync(join(releaseDir, archive))).digest("hex");
writeFileSync(join(releaseDir, `${archive}.sha256`), `${sha256}  ${archive}\n`);
rmSync(stage, { recursive: true, force: true });
console.log(`release/${archive}\nSHA-256 ${sha256}`);
