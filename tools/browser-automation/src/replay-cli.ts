import { replayFile } from "./replay.ts"

const inputIndex = process.argv.indexOf("--input")
const outputIndex = process.argv.indexOf("--output")
const input = inputIndex >= 0 ? process.argv[inputIndex + 1] : undefined
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : undefined
if (!input || !output) throw new Error("Usage: node --experimental-strip-types src/replay-cli.ts --input <file> --output <file>")
const result = await replayFile(input, output)
console.log(JSON.stringify({ state: result.state, count: result.results.length, output }, null, 2))
