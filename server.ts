import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getCasePayload,
  getIndexStatus,
  runForensicQuery,
} from "./server/forensics.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT) || 3000;

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "64kb" }));

  // Basic security headers suited for iframe preview embedding
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/case", (_req, res) => {
    try {
      res.json(getCasePayload());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load case file.";
      console.error("[GET /api/case]", msg);
      res.status(500).json({ error: "Unable to load case documents." });
    }
  });

  app.get("/api/status", (_req, res) => {
    try {
      res.json(getIndexStatus());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to inspect status.";
      console.error("[GET /api/status]", msg);
      res.status(500).json({ error: "Unable to retrieve index status." });
    }
  });

  app.get("/api/eval-questions", (_req, res) => {
    try {
      const dataDir = path.resolve(__dirname, "data");
      const evalPath = path.resolve(dataDir, "eval-questions.json");
      if (!evalPath.startsWith(dataDir + path.sep)) {
        res.status(400).json({ error: "Invalid eval file path." });
        return;
      }
      if (!fs.existsSync(evalPath)) {
        res.status(404).json({ error: "Evaluation questions file not found." });
        return;
      }
      const raw = fs.readFileSync(evalPath, "utf-8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        res.status(500).json({ error: "Evaluation questions file is invalid." });
        return;
      }
      res.json(parsed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load eval questions.";
      console.error("[GET /api/eval-questions]", msg);
      res.status(500).json({ error: "Unable to load evaluation questions." });
    }
  });

  app.post("/api/query", async (req, res) => {
    try {
      const rawQuestion = req.body?.question;
      const rawThreshold = req.body?.threshold;

      if (typeof rawQuestion !== "string") {
        res.status(400).json({ error: "Question must be a text string." });
        return;
      }

      const question = rawQuestion.trim();
      if (question.length === 0) {
        res.status(400).json({ error: "Please enter a question to investigate." });
        return;
      }
      if (question.length > 600) {
        res.status(400).json({ error: "Question must be 600 characters or fewer." });
        return;
      }

      let threshold: number | undefined;
      if (rawThreshold !== undefined && rawThreshold !== null) {
        if (typeof rawThreshold !== "number" || !Number.isFinite(rawThreshold)) {
          res.status(400).json({ error: "Threshold must be a valid number." });
          return;
        }
        threshold = rawThreshold;
      }

      const result = await runForensicQuery(question, threshold);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[POST /api/query]", message);

      if (
        message.includes("GEMINI_API_KEY is not configured") ||
        message.includes("API_KEY_INVALID") ||
        message.includes("PERMISSION_DENIED")
      ) {
        res.status(500).json({
          error:
            "Gemini API access is unavailable. Please verify your API key in Settings > Secrets.",
        });
        return;
      }
      if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
        res.status(429).json({
          error:
            "Gemini API rate limit reached. Please wait a moment and try again.",
        });
        return;
      }

      res.status(500).json({
        error: "Unable to complete the case query right now. Please try again.",
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      const indexHtml = path.resolve(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ForensicQuery server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start ForensicQuery server:", err);
  process.exit(1);
});
