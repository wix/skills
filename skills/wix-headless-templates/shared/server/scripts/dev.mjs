import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handleRequest } from "../server/entry.mjs";

const envFile = new URL("../.env.local", import.meta.url);
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

if (!process.env.WIX_CLIENT_ID?.trim()) {
  throw new Error(
    "Set WIX_CLIENT_ID or run wix env pull before starting the local preview.",
  );
}

const port = Number(process.env.PORT || 4321);
const origin = `http://localhost:${port}`;

createServer(serve).listen(port, "127.0.0.1", () => {
  console.log(`Local preview: ${origin}`);
});

async function serve(incoming, outgoing) {
  try {
    const request = toWebRequest(incoming);
    const asset = await findClientAsset(request);
    const response = asset ?? (await handleRequest(request, process.env));

    await sendResponse(outgoing, response);
  } catch {
    outgoing.writeHead(500);
    outgoing.end("Local server error.");
  }
}

function toWebRequest(incoming) {
  const { method, headers } = incoming;
  const options = { method, headers };

  if (method !== "GET" && method !== "HEAD") {
    options.body = incoming;
    options.duplex = "half";
  }

  return new Request(new URL(incoming.url, origin), options);
}

async function sendResponse(outgoing, response) {
  const body = outgoing.req.method === "HEAD" ? null : await response.bytes();

  outgoing.setHeaders(response.headers);
  outgoing.writeHead(response.status);
  outgoing.end(body);
}

const clientDirectory = fileURLToPath(new URL("../client/", import.meta.url));
const wixDirectory = join(clientDirectory, "_wix/");
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

async function findClientAsset(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return null;
  }

  const { pathname } = new URL(request.url);
  if (pathname === "/") {
    return null;
  }

  try {
    const filePath = join(clientDirectory, decodeURIComponent(pathname));
    if (!filePath.startsWith(clientDirectory) || filePath.startsWith(wixDirectory)) {
      return null;
    }

    const body = await readFile(filePath);
    const contentType = contentTypes[extname(filePath)] ?? "application/octet-stream";

    return new Response(body, { headers: { "Content-Type": contentType } });
  } catch {
    return null;
  }
}
