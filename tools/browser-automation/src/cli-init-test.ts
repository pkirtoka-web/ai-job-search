import { spawnSync } from "node:child_process"
import { join } from "node:path"

const entry = join(process.cwd(), "src", "run-adapter.ts")
const result = spawnSync(process.execPath, ["--experimental-strip-types", entry], { encoding: "utf8" })
if (result.status === 0 || !`${result.stderr}${result.stdout}`.includes("Usage: npm.cmd run browser:hh")) throw new Error("CLI initialization test failed")
console.log("CLI initialization OK: validates arguments without network access")
