// Post-build packaging: checksum of the bundle and a copy of the installer into dist/.
import console from "node:console";
import { createHash } from "node:crypto";
import { copyFileSync, chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const name = "gridhaven-agent.mjs";

const hex = createHash("sha256").update(readFileSync(join(dist, name))).digest("hex");
writeFileSync(join(dist, `${name}.sha256`), `${hex}  ${name}\n`);
copyFileSync(join(root, "packaging", "install.sh"), join(dist, "install.sh"));
chmodSync(join(dist, "install.sh"), 0o755);
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(join(dist, "version.json"), `${JSON.stringify({ version: pkg.version, sha256: hex })}\n`);
console.log(`packaged ${name} sha256 ${hex}`);
