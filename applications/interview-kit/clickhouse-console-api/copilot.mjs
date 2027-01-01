#!/usr/bin/env node
// Thin shim: delegate to the shared copilot. The kit directory is this file's directory.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.KIT_DIR = dirname(fileURLToPath(import.meta.url));
await import("../_shared/copilot.mjs");
