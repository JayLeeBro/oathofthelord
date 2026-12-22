import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3001);
const apiKey = process.env.GOOGLE_CLOUD_TTS_API_KEY || "";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

const speechCache = new Map();

async function synthesizeSpeech(text) {
  if (!apiKey) {
    return { status: 503, body: { error: "GOOGLE_CLOUD_TTS_API_KEY is not configured" } };
  }
  if (speechCache.has(text)) {
    return { status: 200, body: speechCache.get(text), binary: true };
  }

  const response = await fetch(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: text.startsWith("<speak")
          ? { ssml: text }
          : { ssml: `<speak><prosody rate="fast" pitch="-3st">${text}</prosody></speak>` },
        voice: {
          languageCode: "en-US",
          name: "en-US-Neural2-J",
          ssmlGender: "MALE",
        },
        audioConfig: {
          audioEncoding: "MP3",
          speakingRate: 1.12,
          pitch: -2.5,
          volumeGainDb: 2,
        },
      }),
    },
  );
  const data = await response.json();
  if (!response.ok) {
    return { status: response.status, body: { error: data.error?.message || "Google TTS request failed" } };
  }
  const bytes = Buffer.from(data.audioContent, "base64");
  speechCache.set(text, bytes);
  return { status: 200, body: bytes, binary: true };
}

async function handleRequest(request, response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === "POST" && request.url === "/api/speech") {
    let body = "";
    for await (const chunk of request) body += chunk;
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "Invalid JSON" }));
      return;
    }
    const text = String(payload.text || "").trim().slice(0, 120);
    if (!text) {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "Text is required" }));
      return;
    }
    try {
      const result = await synthesizeSpeech(text);
      if (result.binary) {
        response.writeHead(result.status, {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=3600",
        });
        response.end(result.body);
      } else {
        response.writeHead(result.status, { "Content-Type": "application/json" });
        response.end(JSON.stringify(result.body));
      }
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error.message }));
    }
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405);
    response.end("Method Not Allowed");
    return;
  }

  const url = new URL(request.url, `http://${request.headers.host}`);
  const requestedPath = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filePath = path.resolve(root, `.${requestedPath}`);
  if (!filePath.startsWith(root)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error("Not a file");
    const data = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not Found");
  }
}

http.createServer(handleRequest).listen(port, "127.0.0.1", () => {
  console.log(`My3DGame server running at http://127.0.0.1:${port}`);
  if (!apiKey) {
    console.warn("GOOGLE_CLOUD_TTS_API_KEY is not configured; speech endpoint will return 503.");
  }
});
