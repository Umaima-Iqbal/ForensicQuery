# **ForensicQuery**

**A retrieval-based AI assistant that answers questions across case documents with verified citations, neutral contradiction reporting, and honest abstention.**

Built for **DECODEP HackDay 2.0**, challenge **FOR06: ForensicQuery, Ask Questions Across Evidence** (ForensicTech track).

> **All data is fictional.** The demo case (Nexora Labs prototype-file theft) is invented. AI output is a lead, not proof.

---

## **The Problem**

Investigators spend significant time manually searching reports, messages and logs. A normal chatbot is fast but can invent facts or sources, and an uncited answer is unusable in an investigation. Contradictions between witness statements and system logs are easy to miss when evidence is spread across formats.

## **What It Does**

- **Cited answers:** every claim carries a chunk ID and an exact quote. Clicking a citation opens the source with the quote highlighted.
- **Quote verification:** the server checks each quote verbatim against its chunk. An unmatched quote downgrades the answer to *Unverified*.
- **Abstention:** if the evidence is missing, it says "Insufficient evidence in the case file." instead of guessing.
- **Contradiction reporting:** when documents disagree, both versions are shown neutrally and no side is picked.
- **Evaluation tab:** a built-in benchmark of 20 questions scores answer, citation, conflict, abstain and false-abstain rates.
- **Extras:** document viewer with CSV log tables, timeline view, record-only suspect profile (*not a finding of guilt*), query history, PDF export, keyboard shortcuts, responsive mobile layout.

## **How It Works**

1. **Case file:** 14 fictional documents, chunked with IDs like `DOC09-C02`.
2. **Embed:** `gemini-embedding-2`, cached in memory on the server.
3. **Retrieve:** cosine similarity, top 5 chunks.
4. **Answer:** Gemini returns strict JSON (`sufficient_evidence`, `answer`, `citations`, `conflicts`, `confidence`).
5. **Verify:** every quote must exist verbatim in its cited chunk.
6. **Display:** Verified, Conflict, Unverified or Abstain card.

### **Three Layers of Abstention**

1. **Similarity gate:** if the best chunk scores below the adjustable threshold, generation is skipped.
2. **Model flag:** the model must set `sufficient_evidence` to true. Personal data not in the file (address, vehicle, phone records, bank balance) triggers an abstain.
3. **Quote verifier:** citations that cannot be matched verbatim mark the answer *Unverified*.

### **Safeguards**

- The Gemini API key stays on the server and never reaches the browser.
- Questions are length-limited and the threshold is clamped server-side.
- The query endpoint has a per-IP rate limit, and 429 errors are retried with backoff.
- Quote highlights use plain React text slicing, with no raw HTML injection.
- The assistant never states that someone is guilty. It describes only what the documents say.

## **Tech Stack**

React 19 · Vite · Tailwind CSS 4 · Express · TypeScript (`tsx`) · `@google/genai` · jsPDF · lucide-react

## **Run Locally**

**Prerequisites:** Node.js 20+ and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
npm install
cp .env.example .env.local      # set GEMINI_API_KEY inside
npm run dev                     # http://localhost:3000
```

Production:

```bash
npm run build
npm start
```

The server loads both `.env.local` and `.env`. **Never commit your API key.**

| Command | Purpose |
|---|---|
| `npm run dev` | Express + Vite dev server |
| `npm run build` | Production frontend build |
| `npm start` | Production server |
| `npm run lint` | TypeScript type check |

## **API**

| Method | Route | Description |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/case` | Case metadata, documents and chunks |
| GET | `/api/status` | Index and embedding cache status |
| GET | `/api/eval-questions` | Evaluation questions (read-only) |
| POST | `/api/query` | `{ question, threshold? }` returns a verified, abstained or conflict result |

## **Evaluation**

`data/eval-questions.json` holds 20 questions: 10 answerable, 4 contradiction, 6 unanswerable. Open the
