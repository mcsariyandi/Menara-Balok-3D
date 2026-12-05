// salin hasil build web (dist/) ke aset APK Android (android/app/src/main/assets/www)
import { cpSync, rmSync, mkdirSync, existsSync } from "fs";
const out = "android/app/src/main/assets/www";
if (existsSync(out)) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("dist", out, { recursive: true });
console.log("✓ dist → " + out);
