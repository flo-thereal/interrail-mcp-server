import { readFileSync } from "node:fs";

/** One version for the whole package, read from package.json. */
export const VERSION: string = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8")
).version;

export const USER_AGENT = `interrail-mcp-server/${VERSION}`;
