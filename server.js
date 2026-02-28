import { createServer } from "node:http";
import { readFile, mkdir, mkdtemp } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function runRubyScraper() {
  const tmpRoot = path.join(os.tmpdir(), "acc-disc-");
  await mkdir(os.tmpdir(), { recursive: true });
  const workDir = await mkdtemp(tmpRoot);
  const outputPath = path.join(workDir, "result.json");

  const scriptPath = path.join(__dirname, "scripts", "acc_disconnections_scraper.rb");

  await new Promise((resolve, reject) => {
    const child = spawn("ruby", [scriptPath, "--output", outputPath], {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr || `Ruby scraper exited with code ${code}`));
    });
  });

  const raw = await readFile(outputPath, "utf8");
  return JSON.parse(raw);
}

function serveStatic(req, res) {
  let requestPath = req.url === "/" ? "/index.html" : req.url;
  requestPath = requestPath.split("?")[0];

  const fsPath = path.join(__dirname, requestPath);
  if (!fsPath.startsWith(__dirname)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  const ext = path.extname(fsPath);
  const contentType = CONTENT_TYPES[ext] || "application/octet-stream";

  const stream = createReadStream(fsPath);
  stream.on("open", () => {
    res.writeHead(200, { "Content-Type": contentType });
  });
  stream.on("error", () => {
    sendJson(res, 404, { error: "Not found" });
  });
  stream.pipe(res);
}

const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/scrape") {
    try {
      const payload = await runRubyScraper();
      sendJson(res, 200, payload);
    } catch (error) {
      sendJson(res, 500, { error: error.message || "Unexpected error" });
    }
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
});

server.listen(PORT, () => {
  console.log(`Local server running: http://localhost:${PORT}`);
});
