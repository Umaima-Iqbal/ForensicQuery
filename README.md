# ForensicQuery

Evidence-grounded investigation workbench for the fictional Nexora Labs case file (`NX-IR-2026-1022`).

> **Disclaimer:** Fictional data. AI output is a lead, not proof.

## Environment Variables

The server (`server.ts`) loads environment variables from **both `.env.local` and `.env`** using `dotenv.config(...)`. Values already set in the runtime environment take precedence, followed by `.env.local`, then `.env`.

See `.env.example` for required variables:

- `GEMINI_API_KEY`: Gemini API key used for embeddings (`gemini-embedding-2`) and structured JSON answers (`gemini-helium`).
- `APP_URL`: Optional hosted URL of the application.

## Scripts

- `npm run dev` — Start development server (`tsx server.ts`) with Vite middleware on port `3000`.
- `npm run build` — Build the client bundle into `dist/`.
- `npm run start` — Start the production server (`NODE_ENV=production tsx server.ts`).
- `npm run lint` — Run TypeScript type checks (`tsc --noEmit`).

## API Endpoints

- `GET /api/health` — Health check.
- `GET /api/case` — Case metadata and chunked documents.
- `GET /api/status` — Embedding index status (background warm-up starts automatically when the server boots).
- `GET /api/eval-questions` — Benchmark questions from `data/eval-questions.json`.
- `POST /api/query` — Evidence-grounded Q&A with verbatim quote verification (rate limited to 20 requests/minute per IP).
