import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSarah } from "./src/engine.js";
import { formatStamp } from "./src/format.js";
import { DEMO_NOW } from "./src/seed.js";

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, "public");

const FILES = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/styles.css", { file: "styles.css", type: "text/css; charset=utf-8" }],
  ["/app.js", { file: "app.js", type: "text/javascript; charset=utf-8" }],
]);

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw fail("invalid", "The request body was not valid JSON.");
  }
}

function withAction(sarah, action) {
  return { ...sarah.snapshot(), action };
}

export function createHandler(sarah) {
  return async function handler(request, response) {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/favicon.ico") {
        response.writeHead(204);
        response.end();
        return;
      }

      if (url.pathname === "/api/state" && request.method === "GET") {
        sendJson(response, 200, sarah.snapshot());
        return;
      }

      if (request.method === "POST" && url.pathname.startsWith("/api/")) {
        const body = await readJson(request);
        let action;
        if (url.pathname === "/api/reset") action = sarah.reset();
        else if (url.pathname === "/api/jump") action = sarah.jumpToNextSend();
        else if (url.pathname === "/api/dispatch") action = sarah.dispatchDue();
        else if (url.pathname === "/api/reply") action = sarah.applyReply(body.appointmentId, body.text);
        else if (url.pathname === "/api/send") action = sarah.sendTemplate(body.appointmentId, body.templateId);
        else if (url.pathname === "/api/cancel") action = sarah.cancel(body.appointmentId);
        else {
          sendJson(response, 404, { error: "That action is not on this demo." });
          return;
        }
        sendJson(response, 200, withAction(sarah, action));
        return;
      }

      const asset = FILES.get(url.pathname);
      if (!asset || request.method !== "GET") {
        sendJson(response, 404, { error: "Not found." });
        return;
      }
      const contents = await readFile(join(publicDir, asset.file));
      response.writeHead(200, {
        "content-type": asset.type,
        "cache-control": "no-store",
        "content-length": contents.length,
      });
      response.end(contents);
    } catch (error) {
      const status = error.code === "not_found" ? 404 : 400;
      sendJson(response, status, { error: error.message || "Something went wrong." });
    }
  };
}

export function startServer({ port = 0, host = "127.0.0.1", sarah = createSarah() } = {}) {
  const server = createServer(createHandler(sarah));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        server,
        sarah,
        url: `http://${host}:${address.port}`,
      });
    });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = process.env.PORT ? Number(process.env.PORT) : 8788;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("PORT must be a whole number from 0 to 65535.");
    process.exit(1);
  }
  startServer({ port, host: "127.0.0.1" }).then((running) => {
    console.log("Sarah SMS demo");
    console.log(`Open ${running.url}`);
    console.log(`The demo clock starts at ${formatStamp(DEMO_NOW)}. Messages stay on this machine.`);
  }).catch((error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Set PORT to a free port and try again.`);
      process.exit(1);
    }
    console.error(error.message || error);
    process.exit(1);
  });
}
