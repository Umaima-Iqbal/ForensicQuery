import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface CaseDocumentRaw {
  doc_id: string;
  title: string;
  type: string;
  date: string;
  content: string;
}

export interface DocumentChunk {
  chunk_id: string;
  doc_id: string;
  exhibit_ref: string;
  doc_title: string;
  doc_type: string;
  doc_date: string;
  section_index: number;
  text: string;
}

export interface IndexedCaseDocument {
  doc_id: string;
  exhibit_ref: string;
  title: string;
  type: string;
  date: string;
  author: string;
  summary: string;
  chunk_count: number;
  chunks: DocumentChunk[];
}

export interface CasePayload {
  case_id: string;
  case_title: string;
  case_subtitle: string;
  jurisdiction: string;
  opened_date: string;
  disclaimer: string;
  embedding_model: string;
  generation_model: string;
  default_threshold: number;
  top_k: number;
  total_chunks: number;
  documents: IndexedCaseDocument[];
}

export interface RetrievedChunk extends DocumentChunk {
  similarity: number;
  rank: number;
}

export interface VerifiedCitation {
  chunk_id: string;
  quote: string;
  verified: boolean;
  reason?: string;
  doc_id?: string;
  doc_title?: string;
  exhibit_ref?: string;
  similarity?: number;
  match_start?: number;
  match_end?: number;
}

export type ConfidenceLevel = "high" | "medium" | "low";
export type VerificationStatus = "verified" | "unverified" | "abstained";

export interface QueryResultPayload {
  query_id: string;
  question: string;
  timestamp: string;
  threshold: number;
  top_similarity: number;
  sufficient_evidence: boolean;
  abstained: boolean;
  abstain_reason?: "low_similarity" | "insufficient_evidence";
  verification_status: VerificationStatus;
  answer: string;
  model_note?: string;
  citations: VerifiedCitation[];
  conflicts: string[];
  confidence: ConfidenceLevel;
  retrieved_chunks: RetrievedChunk[];
  models: {
    embedding: string;
    generation: string;
  };
}

interface RawModelResponse {
  sufficient_evidence: boolean;
  answer: string;
  citations: Array<{ chunk_id: string; quote: string }>;
  conflicts: string[];
  confidence: ConfidenceLevel;
}

export const EMBEDDING_MODEL = "gemini-embedding-2";
export const GENERATION_MODEL = "gemini-helium";
export const TOP_K = 5;
export const DEFAULT_SIMILARITY_THRESHOLD = 0.55;
export const ABSTAIN_MESSAGE = "Insufficient evidence in the case file.";

const CASE_METADATA = {
  case_id: "NX-IR-2026-1022",
  case_title: "Nexora Labs Prototype File Theft",
  case_subtitle:
    "Internal review concerning the unauthorized export of NX-V4-Prototype.tar.gz from Lab Workstation LAB-WS-14 on October 22, 2026.",
  jurisdiction: "Fictional Internal Review",
  opened_date: "2026-10-23",
  disclaimer: "Fictional data. AI output is a lead, not proof.",
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "..", "data");
const CASE_FILE_PATH = path.resolve(DATA_DIR, "case-documents.json");

if (!CASE_FILE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error("Invalid case file path configuration.");
}

let cachedCase: CasePayload | null = null;
let cachedChunks: DocumentChunk[] = [];
let embeddingCache: Map<string, number[]> | null = null;
let embeddingCacheKeyFingerprint = "";
let indexingPromise: Promise<Map<string, number[]>> | null = null;
let lastWarmUpError: string | null = null;
let lastWarmUpErrorKeyFingerprint = "";
const queryEmbeddingCache = new Map<string, number[]>();
let queryEmbeddingCacheKeyFingerprint = "";

export function isAuthOrKeyError(message: string): boolean {
  return (
    message.includes("is not configured on the server") ||
    message.includes("API_KEY_INVALID") ||
    message.includes("API key not valid") ||
    message.includes("UNAUTHENTICATED") ||
    message.includes("ACCESS_TOKEN_TYPE_UNSUPPORTED") ||
    message.includes("PERMISSION_DENIED")
  );
}

const INVALID_KEY_USER_MESSAGE =
  "GEMINI_API_KEY is missing or invalid. Please select or paste a valid Gemini API key (starting with AIza...) in Settings > Secrets and refresh the preview.";

function getConfiguredApiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() ?? "";
}

function createAiClient(): GoogleGenAI {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function isCsvDocument(type: string, content: string): boolean {
  const lowerType = type.toLowerCase();
  if (lowerType.includes("access log") || lowerType.includes("badge-entry log")) {
    return true;
  }
  const lines = content.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length >= 10 && lines[0].includes(",") && lines[1].includes(",")) {
    return true;
  }
  return false;
}

/**
 * Splits a document's content cleanly into searchable chunks while preserving
 * exact original substrings for verbatim quote verification.
 */
function chunkDocumentContent(doc: CaseDocumentRaw): string[] {
  const trimmed = doc.content.trim();
  if (!trimmed) return [];

  if (isCsvDocument(doc.type, trimmed)) {
    const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) return [trimmed];
    const header = lines[0];
    const rows = lines.slice(1);
    const rowsPerChunk = 10;
    const chunks: string[] = [];
    for (let i = 0; i < rows.length; i += rowsPerChunk) {
      const slice = rows.slice(i, i + rowsPerChunk);
      chunks.push([header, ...slice].join("\n"));
    }
    return chunks;
  }

  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== "---");

  if (paragraphs.length === 0) return [trimmed];

  // Keep 150-250 word narrative exhibits cohesive so top-5 retrieval surfaces distinct sources
  const chunks: string[] = [];
  let buffer = "";
  const maxWords = 260;

  for (const para of paragraphs) {
    const bufferWords = buffer ? buffer.split(/\s+/).length : 0;
    const paraWords = para.split(/\s+/).length;

    if (!buffer) {
      buffer = para;
    } else if (bufferWords + paraWords <= maxWords) {
      buffer = `${buffer}\n\n${para}`;
    } else {
      chunks.push(buffer);
      buffer = para;
    }
  }
  if (buffer) {
    chunks.push(buffer);
  }
  return chunks;
}

function deriveSummary(doc: CaseDocumentRaw): string {
  if (isCsvDocument(doc.type, doc.content)) {
    const rows = doc.content.trim().split("\n").filter(Boolean).length - 1;
    return `Structured CSV-style ${doc.type.toLowerCase()} containing ${Math.max(rows, 0)} timestamped records from ${doc.date}.`;
  }
  const firstSentenceMatch = doc.content.replace(/\s+/g, " ").match(/[^.!?]+[.!?]/);
  const candidate = firstSentenceMatch ? firstSentenceMatch[0].trim() : doc.content.slice(0, 140).trim();
  return candidate.length > 155 ? `${candidate.slice(0, 152)}...` : candidate;
}

function deriveSourceLabel(doc: CaseDocumentRaw): string {
  const authorMatch = doc.content.match(
    /(?:Prepared by|Author|Conducted by|Source|Assignee|From):\s*([^.\n]+)/i
  );
  if (authorMatch && authorMatch[1]) {
    return authorMatch[1].trim();
  }
  return "Nexora Labs Archive";
}

function loadAndChunkCase(): { payload: CasePayload; chunks: DocumentChunk[] } {
  if (cachedCase) {
    return { payload: cachedCase, chunks: cachedChunks };
  }

  const rawText = fs.readFileSync(CASE_FILE_PATH, "utf-8");
  const rawDocs: CaseDocumentRaw[] = JSON.parse(rawText);

  const chunks: DocumentChunk[] = [];
  const documents: IndexedCaseDocument[] = rawDocs.map((doc, idx) => {
    const exhibitRef = `Exhibit ${String(idx + 1).padStart(2, "0")}`;
    const sections = chunkDocumentContent(doc);
    const docChunks: DocumentChunk[] = sections.map((section, sectionIdx) => {
      const chunkNumber = String(sectionIdx + 1).padStart(2, "0");
      const chunk: DocumentChunk = {
        chunk_id: `${doc.doc_id}-C${chunkNumber}`,
        doc_id: doc.doc_id,
        exhibit_ref: exhibitRef,
        doc_title: doc.title,
        doc_type: doc.type,
        doc_date: doc.date,
        section_index: sectionIdx + 1,
        text: section,
      };
      chunks.push(chunk);
      return chunk;
    });

    return {
      doc_id: doc.doc_id,
      exhibit_ref: exhibitRef,
      title: doc.title,
      type: doc.type,
      date: doc.date,
      author: deriveSourceLabel(doc),
      summary: deriveSummary(doc),
      chunk_count: docChunks.length,
      chunks: docChunks,
    };
  });

  cachedChunks = chunks;
  cachedCase = {
    case_id: CASE_METADATA.case_id,
    case_title: CASE_METADATA.case_title,
    case_subtitle: CASE_METADATA.case_subtitle,
    jurisdiction: CASE_METADATA.jurisdiction,
    opened_date: CASE_METADATA.opened_date,
    disclaimer: CASE_METADATA.disclaimer,
    embedding_model: EMBEDDING_MODEL,
    generation_model: GENERATION_MODEL,
    default_threshold: DEFAULT_SIMILARITY_THRESHOLD,
    top_k: TOP_K,
    total_chunks: chunks.length,
    documents,
  };

  return { payload: cachedCase, chunks: cachedChunks };
}

export function getCasePayload(): CasePayload {
  return loadAndChunkCase().payload;
}

export function getIndexStatus(): {
  indexed: boolean;
  index_error: string | null;
  total_chunks: number;
  cached_embeddings: number;
  embedding_model: string;
  generation_model: string;
  default_threshold: number;
  top_k: number;
} {
  const { chunks } = loadAndChunkCase();
  const keyFingerprint = getConfiguredApiKey().slice(-6);
  const validCache =
    embeddingCache !== null &&
    embeddingCacheKeyFingerprint === keyFingerprint &&
    embeddingCache.size === chunks.length;

  const activeError =
    !validCache && lastWarmUpErrorKeyFingerprint === keyFingerprint
      ? lastWarmUpError
      : null;

  return {
    indexed: validCache,
    index_error: activeError,
    total_chunks: chunks.length,
    cached_embeddings: validCache && embeddingCache ? embeddingCache.size : 0,
    embedding_model: EMBEDDING_MODEL,
    generation_model: GENERATION_MODEL,
    default_threshold: DEFAULT_SIMILARITY_THRESHOLD,
    top_k: TOP_K,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isDailyQuotaError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("per day") ||
    lower.includes("daily") ||
    /retry in \d+h/i.test(message)
  );
}

const RATE_LIMIT_BACKOFF_MS = [4000, 10000, 20000] as const;

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit =
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        (typeof err === "object" &&
          err !== null &&
          "status" in err &&
          (err as { status?: unknown }).status === 429);

      // Daily/hard quotas cannot recover within a request timeout — fail immediately.
      if (isRateLimit && isDailyQuotaError(msg)) {
        throw err;
      }

      const isRetryable =
        isRateLimit ||
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE");
      const allowedAttempts = isRateLimit ? maxAttempts : Math.min(maxAttempts, 3);
      if (!isRetryable || attempt >= allowedAttempts) {
        throw err;
      }
      const waitMs = isRateLimit
        ? RATE_LIMIT_BACKOFF_MS[Math.min(attempt - 1, RATE_LIMIT_BACKOFF_MS.length - 1)]
        : 300 * Math.pow(2, attempt - 1);
      await sleep(waitMs);
    }
  }
  throw lastError;
}

async function embedSingleText(ai: GoogleGenAI, text: string): Promise<number[]> {
  const result = await withRetry(() =>
    ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
    })
  );

  const values = result.embeddings?.[0]?.values;
  if (!values || !Array.isArray(values) || values.length === 0) {
    throw new Error("Embedding service returned an empty vector.");
  }
  return values;
}

async function getCachedQueryEmbedding(
  ai: GoogleGenAI,
  question: string
): Promise<number[]> {
  const keyFingerprint = getConfiguredApiKey().slice(-6);
  if (queryEmbeddingCacheKeyFingerprint !== keyFingerprint) {
    queryEmbeddingCache.clear();
    queryEmbeddingCacheKeyFingerprint = keyFingerprint;
  }

  const normalized = question.trim();
  const cached = queryEmbeddingCache.get(normalized);
  if (cached) {
    return cached;
  }

  const vector = await embedSingleText(ai, normalized);
  if (queryEmbeddingCache.size >= 200) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (oldestKey !== undefined) {
      queryEmbeddingCache.delete(oldestKey);
    }
  }
  queryEmbeddingCache.set(normalized, vector);
  return vector;
}

async function ensureChunkEmbeddings(ai: GoogleGenAI): Promise<Map<string, number[]>> {
  const { chunks } = loadAndChunkCase();
  const keyFingerprint = getConfiguredApiKey().slice(-6);

  if (
    embeddingCache &&
    embeddingCacheKeyFingerprint === keyFingerprint &&
    embeddingCache.size === chunks.length
  ) {
    return embeddingCache;
  }

  if (indexingPromise) {
    return indexingPromise;
  }

  indexingPromise = (async () => {
    const map = new Map<string, number[]>();
    const concurrency = 4;
    let cursor = 0;

    async function worker(): Promise<void> {
      while (cursor < chunks.length) {
        const index = cursor;
        cursor += 1;
        const chunk = chunks[index];
        const textToEmbed = `${chunk.doc_title} (${chunk.doc_type}, ${chunk.doc_date}): ${chunk.text}`;
        const vector = await embedSingleText(ai, textToEmbed);
        map.set(chunk.chunk_id, vector);
      }
    }

    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(concurrency, chunks.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    embeddingCache = map;
    embeddingCacheKeyFingerprint = keyFingerprint;
    lastWarmUpError = null;
    lastWarmUpErrorKeyFingerprint = "";
    return map;
  })();

  try {
    return await indexingPromise;
  } finally {
    indexingPromise = null;
  }
}

export function warmUpEmbeddings(): void {
  loadAndChunkCase();
  const apiKey = getConfiguredApiKey();
  const keyFingerprint = apiKey.slice(-6);
  if (!apiKey) {
    lastWarmUpError = INVALID_KEY_USER_MESSAGE;
    lastWarmUpErrorKeyFingerprint = keyFingerprint;
    return;
  }
  try {
    const ai = createAiClient();
    ensureChunkEmbeddings(ai).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (isAuthOrKeyError(msg)) {
        lastWarmUpError = INVALID_KEY_USER_MESSAGE;
        lastWarmUpErrorKeyFingerprint = keyFingerprint;
        console.warn("[warmUpEmbeddings]", INVALID_KEY_USER_MESSAGE);
      } else {
        lastWarmUpError = msg;
        lastWarmUpErrorKeyFingerprint = keyFingerprint;
        console.warn("[warmUpEmbeddings]", msg);
      }
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    lastWarmUpError = isAuthOrKeyError(msg) ? INVALID_KEY_USER_MESSAGE : msg;
    lastWarmUpErrorKeyFingerprint = keyFingerprint;
    console.warn("[warmUpEmbeddings]", lastWarmUpError);
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

/**
 * Finds the exact verbatim quote inside chunkText while tolerating only
 * whitespace run differences (spaces/newlines/tabs) and returns the original
 * [start, end) character span in chunkText for safe React highlighting.
 */
function findVerbatimQuoteSpan(
  chunkText: string,
  quote: string
): { start: number; end: number } | null {
  const trimmed = quote.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const directIdx = chunkText.indexOf(trimmed);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + trimmed.length };
  }

  let normChunk = "";
  const indexMap: number[] = [];
  let inWhitespace = false;

  for (let i = 0; i < chunkText.length; i++) {
    const ch = chunkText[i];
    if (/\s/.test(ch)) {
      if (!inWhitespace && normChunk.length > 0) {
        normChunk += " ";
        indexMap.push(i);
        inWhitespace = true;
      }
    } else {
      normChunk += ch;
      indexMap.push(i);
      inWhitespace = false;
    }
  }

  const normQuote = trimmed.replace(/\s+/g, " ");
  const foundIdx = normChunk.indexOf(normQuote);
  if (foundIdx === -1) {
    return null;
  }

  const start = indexMap[foundIdx];
  const lastCharIdx = indexMap[foundIdx + normQuote.length - 1];
  return { start, end: lastCharIdx + 1 };
}

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    sufficient_evidence: {
      type: "boolean",
      description:
        "True only if the provided excerpts contain enough information to answer the question directly without outside knowledge.",
    },
    answer: {
      type: "string",
      description:
        "Evidence-only answer describing what the documents say. Never state that someone is guilty. If sufficient_evidence is false, answer exactly 'Insufficient evidence in the case file.'",
    },
    citations: {
      type: "array",
      description:
        "Every claim must have a citation with chunk_id and an exact verbatim quote copied from that chunk (under 25 words).",
      items: {
        type: "object",
        properties: {
          chunk_id: {
            type: "string",
            description: "Exact chunk_id from the retrieved excerpts (e.g. DOC09-C02).",
          },
          quote: {
            type: "string",
            description:
              "Exact verbatim contiguous substring copied from that chunk, strictly under 25 words.",
          },
        },
        required: ["chunk_id", "quote"],
      },
    },
    conflicts: {
      type: "array",
      description:
        "If excerpts contradict each other, report both versions neutrally and do not pick a side (empty array if none).",
      items: { type: "string" },
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
      description: "Confidence grounded strictly in the retrieved excerpts.",
    },
  },
  required: ["sufficient_evidence", "answer", "citations", "conflicts", "confidence"],
};

const SYSTEM_INSTRUCTION = [
  "You are ForensicQuery, an assistant that answers questions ONLY from the provided case-file excerpts. Rules:",
  "1. Use only the excerpts given. Never use outside knowledge.",
  "2. If the excerpts do not contain enough information, set sufficient_evidence to false and answer \"Insufficient evidence in the case file.\"",
  "3. Every claim must have a citation with chunk_id and an EXACT quote copied from that chunk (under 25 words).",
  "4. If excerpts contradict each other, report both versions in conflicts and do not pick a side.",
  "5. Never state that someone is guilty. Describe only what the documents say.",
  "6. Output valid JSON matching the schema, nothing else.",
  "7. If the question asks for personal data (home address, vehicle or licence plate, phone or SMS records, bank balance, medical or family details) that is not explicitly written in an excerpt, set sufficient_evidence to false. Related but different data (for example a corporate card amount) does not answer a question about a personal bank balance. Also set sufficient_evidence to false when asked for the current location or serial number of an item the excerpts say has not been recovered.",
].join("\n");

function buildSafeId(): string {
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function runForensicQuery(
  question: string,
  thresholdInput?: number
): Promise<QueryResultPayload> {
  const { chunks } = loadAndChunkCase();
  const threshold =
    typeof thresholdInput === "number" && Number.isFinite(thresholdInput)
      ? Math.min(0.95, Math.max(0.1, Number(thresholdInput.toFixed(2))))
      : DEFAULT_SIMILARITY_THRESHOLD;

  const ai = createAiClient();
  const chunkEmbeddings = await ensureChunkEmbeddings(ai);
  const queryVector = await getCachedQueryEmbedding(ai, question);

  const scored = chunks
    .map((chunk) => {
      const vec = chunkEmbeddings.get(chunk.chunk_id);
      const similarity = vec ? cosineSimilarity(queryVector, vec) : 0;
      return {
        ...chunk,
        similarity: Number(similarity.toFixed(4)),
      };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, TOP_K)
    .map((chunk, idx) => ({ ...chunk, rank: idx + 1 }));

  const topSimilarity = scored.length > 0 ? scored[0].similarity : 0;
  const timestamp = new Date().toISOString();

  if (topSimilarity < threshold) {
    return {
      query_id: buildSafeId(),
      question,
      timestamp,
      threshold,
      top_similarity: topSimilarity,
      sufficient_evidence: false,
      abstained: true,
      abstain_reason: "low_similarity",
      verification_status: "abstained",
      answer: ABSTAIN_MESSAGE,
      model_note: `Highest cosine similarity (${topSimilarity.toFixed(3)}) is below the threshold (${threshold.toFixed(2)}). Generation was skipped.`,
      citations: [],
      conflicts: [],
      confidence: "low",
      retrieved_chunks: scored,
      models: {
        embedding: EMBEDDING_MODEL,
        generation: GENERATION_MODEL,
      },
    };
  }

  const contextBlocks = scored
    .map(
      (c) =>
        `[chunk_id: ${c.chunk_id} | doc: ${c.doc_title} (${c.doc_type}, ${c.doc_date}) | similarity: ${c.similarity.toFixed(3)}]\n${c.text}`
    )
    .join("\n\n---\n\n");

  const prompt = `QUESTION:\n${question}\n\nCASE-FILE EXCERPTS (TOP ${scored.length}):\n\n${contextBlocks}\n\nOutput valid JSON matching the schema, nothing else.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GENERATION_MODEL,
      system_instruction: SYSTEM_INSTRUCTION,
      input: prompt,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RESPONSE_SCHEMA,
      },
    })
  );

  const rawOutput = interaction.output_text?.trim();
  if (!rawOutput) {
    throw new Error("Model returned an empty response.");
  }

  let parsed: RawModelResponse;
  try {
    parsed = JSON.parse(rawOutput) as RawModelResponse;
  } catch {
    throw new Error("Model output did not conform to valid JSON.");
  }

  const chunkMap = new Map<string, RetrievedChunk>();
  for (const ch of scored) {
    chunkMap.set(ch.chunk_id, ch);
  }

  const verifiedCitations: VerifiedCitation[] = (
    Array.isArray(parsed.citations) ? parsed.citations : []
  ).map((cit) => {
    const chunkId = typeof cit.chunk_id === "string" ? cit.chunk_id.trim() : "";
    const quote = typeof cit.quote === "string" ? cit.quote.trim() : "";
    const chunk = chunkMap.get(chunkId);

    if (!chunk) {
      return {
        chunk_id: chunkId || "unknown",
        quote,
        verified: false,
        reason: "Referenced chunk_id was not present in the retrieved top 5 chunks.",
      };
    }

    if (!quote) {
      return {
        chunk_id: chunkId,
        quote,
        verified: false,
        reason: "Citation quote was empty.",
        doc_id: chunk.doc_id,
        doc_title: chunk.doc_title,
        exhibit_ref: chunk.exhibit_ref,
        similarity: chunk.similarity,
      };
    }

    const span = findVerbatimQuoteSpan(chunk.text, quote);
    if (!span) {
      return {
        chunk_id: chunkId,
        quote,
        verified: false,
        reason: "Quote was not found verbatim inside this chunk.",
        doc_id: chunk.doc_id,
        doc_title: chunk.doc_title,
        exhibit_ref: chunk.exhibit_ref,
        similarity: chunk.similarity,
      };
    }

    return {
      chunk_id: chunkId,
      quote: chunk.text.slice(span.start, span.end),
      verified: true,
      doc_id: chunk.doc_id,
      doc_title: chunk.doc_title,
      exhibit_ref: chunk.exhibit_ref,
      similarity: chunk.similarity,
      match_start: span.start,
      match_end: span.end,
    };
  });

  const conflicts = Array.isArray(parsed.conflicts)
    ? parsed.conflicts.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    : [];

  const confidence: ConfidenceLevel =
    parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low"
      ? parsed.confidence
      : "low";

  const sufficientEvidence = Boolean(parsed.sufficient_evidence);

  if (!sufficientEvidence) {
    return {
      query_id: buildSafeId(),
      question,
      timestamp,
      threshold,
      top_similarity: topSimilarity,
      sufficient_evidence: false,
      abstained: true,
      abstain_reason: "insufficient_evidence",
      verification_status: "abstained",
      answer: ABSTAIN_MESSAGE,
      model_note:
        typeof parsed.answer === "string" &&
        parsed.answer.trim().length > 0 &&
        parsed.answer.trim() !== ABSTAIN_MESSAGE
          ? parsed.answer.trim()
          : "The retrieved excerpts do not contain enough information to answer this question.",
      citations: verifiedCitations,
      conflicts,
      confidence,
      retrieved_chunks: scored,
      models: {
        embedding: EMBEDDING_MODEL,
        generation: GENERATION_MODEL,
      },
    };
  }

  const allVerified =
    verifiedCitations.length > 0 && verifiedCitations.every((c) => c.verified);

  return {
    query_id: buildSafeId(),
    question,
    timestamp,
    threshold,
    top_similarity: topSimilarity,
    sufficient_evidence: true,
    abstained: false,
    verification_status: allVerified ? "verified" : "unverified",
    answer:
      typeof parsed.answer === "string" && parsed.answer.trim().length > 0
        ? parsed.answer.trim()
        : ABSTAIN_MESSAGE,
    citations: verifiedCitations,
    conflicts,
    confidence,
    retrieved_chunks: scored,
    models: {
      embedding: EMBEDDING_MODEL,
      generation: GENERATION_MODEL,
    },
  };
}
