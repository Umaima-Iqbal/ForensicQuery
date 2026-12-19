import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface CaseDocumentRaw {
  doc_id: string;
  exhibit_ref: string;
  title: string;
  type: string;
  date: string;
  author: string;
  summary: string;
  sections: string[];
}

export interface CaseFileRaw {
  case_id: string;
  case_title: string;
  case_subtitle: string;
  jurisdiction: string;
  opened_date: string;
  disclaimer: string;
  documents: CaseDocumentRaw[];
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

function createAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function loadAndChunkCase(): { payload: CasePayload; chunks: DocumentChunk[] } {
  if (cachedCase) {
    return { payload: cachedCase, chunks: cachedChunks };
  }

  const rawText = fs.readFileSync(CASE_FILE_PATH, "utf-8");
  const raw: CaseFileRaw = JSON.parse(rawText);

  const chunks: DocumentChunk[] = [];
  const documents: IndexedCaseDocument[] = raw.documents.map((doc) => {
    const docChunks: DocumentChunk[] = doc.sections.map((section, idx) => {
      const chunkNumber = String(idx + 1).padStart(2, "0");
      const chunk: DocumentChunk = {
        chunk_id: `${doc.doc_id}-C${chunkNumber}`,
        doc_id: doc.doc_id,
        exhibit_ref: doc.exhibit_ref,
        doc_title: doc.title,
        doc_type: doc.type,
        doc_date: doc.date,
        section_index: idx + 1,
        text: section.trim(),
      };
      chunks.push(chunk);
      return chunk;
    });

    return {
      doc_id: doc.doc_id,
      exhibit_ref: doc.exhibit_ref,
      title: doc.title,
      type: doc.type,
      date: doc.date,
      author: doc.author,
      summary: doc.summary,
      chunk_count: docChunks.length,
      chunks: docChunks,
    };
  });

  cachedChunks = chunks;
  cachedCase = {
    case_id: raw.case_id,
    case_title: raw.case_title,
    case_subtitle: raw.case_subtitle,
    jurisdiction: raw.jurisdiction,
    opened_date: raw.opened_date,
    disclaimer: raw.disclaimer,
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
  total_chunks: number;
  cached_embeddings: number;
  embedding_model: string;
  generation_model: string;
  default_threshold: number;
  top_k: number;
} {
  const { chunks } = loadAndChunkCase();
  const keyFingerprint = (process.env.GEMINI_API_KEY ?? "").slice(-6);
  const validCache =
    embeddingCache !== null &&
    embeddingCacheKeyFingerprint === keyFingerprint &&
    embeddingCache.size === chunks.length;

  return {
    indexed: validCache,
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

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes("429") ||
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("RESOURCE_EXHAUSTED");
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      await sleep(300 * Math.pow(2, attempt - 1));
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

async function ensureChunkEmbeddings(ai: GoogleGenAI): Promise<Map<string, number[]>> {
  const { chunks } = loadAndChunkCase();
  const keyFingerprint = (process.env.GEMINI_API_KEY ?? "").slice(-6);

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
        // Embed chunk text prefixed with doc title/exhibit context for stronger semantic recall
        const textToEmbed = `${chunk.doc_title} (${chunk.exhibit_ref}, ${chunk.doc_date}): ${chunk.text}`;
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
    return map;
  })();

  try {
    return await indexingPromise;
  } finally {
    indexingPromise = null;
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
 * [start, end) character span in chunkText for exact safe React highlighting.
 */
function findVerbatimQuoteSpan(
  chunkText: string,
  quote: string
): { start: number; end: number } | null {
  const trimmed = quote.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Fast path: direct character-for-character match
  const directIdx = chunkText.indexOf(trimmed);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + trimmed.length };
  }

  // Normalize consecutive whitespace while mapping every normalized char back to source index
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
        "True only if the provided case file chunks directly and sufficiently answer the question without speculation.",
    },
    answer: {
      type: "string",
      description:
        "Clear, neutral, evidence-bound summary answering the question strictly from the retrieved chunks. If sufficient_evidence is false, briefly state what evidence is missing.",
    },
    citations: {
      type: "array",
      description:
        "List of verbatim citations supporting every factual claim in the answer.",
      items: {
        type: "object",
        properties: {
          chunk_id: {
            type: "string",
            description: "Exact chunk_id from the retrieved context (e.g. DOC-02-C02).",
          },
          quote: {
            type: "string",
            description:
              "Exact verbatim contiguous substring copied character-for-character from that chunk's text.",
          },
        },
        required: ["chunk_id", "quote"],
      },
    },
    conflicts: {
      type: "array",
      description:
        "Any explicit contradictions or discrepancies found between retrieved chunks (empty array if none).",
      items: { type: "string" },
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
      description: "Confidence level grounded strictly in the retrieved evidence.",
    },
  },
  required: ["sufficient_evidence", "answer", "citations", "conflicts", "confidence"],
};

const SYSTEM_INSTRUCTION = [
  "You are ForensicQuery, a strict evidence-grounded case-file analyst.",
  "Use ONLY the 5 retrieved case file chunks provided in the user prompt. Do not use outside knowledge, invent facts, or speculate.",
  "Every factual claim in your answer must be supported by a citation in the citations array containing the exact chunk_id and a verbatim, character-for-character contiguous quote copied directly from that chunk's text (do not paraphrase, do not use ellipses '...', do not modify punctuation or capitalization).",
  "Carefully compare statements across different documents. Whenever two chunks contradict each other (e.g. times, locations, lock states, IT tickets vs verbal claims), explicitly list each conflict in the conflicts array and cite both sides.",
  "If the retrieved chunks do NOT contain enough direct information to answer the question reliably, set sufficient_evidence to false, set confidence to 'low', leave citations empty or include only directly relevant partial quotes, and concisely explain what is missing from the record.",
  "Remind nothing of policy or disclaimers inside the answer text; return strictly valid JSON matching the schema.",
].join(" ");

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

  // 1. Ensure all case document chunks are embedded via gemini-embedding-2
  const chunkEmbeddings = await ensureChunkEmbeddings(ai);

  // 2. Embed the user's question
  const queryVector = await embedSingleText(ai, question);

  // 3. Score by cosine similarity and take top 5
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

  // 4. Abstain immediately if top cosine similarity falls below threshold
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
      model_note: `Highest cosine similarity (${topSimilarity.toFixed(3)}) is below the retrieval threshold (${threshold.toFixed(2)}). Generation was skipped to prevent unsupported speculation.`,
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

  // 5. Call Gemini via Interactions API with strict JSON schema
  const contextBlocks = scored
    .map(
      (c) =>
        `[chunk_id: ${c.chunk_id} | doc: ${c.doc_title} (${c.exhibit_ref}, ${c.doc_date}) | similarity: ${c.similarity.toFixed(3)}]\n${c.text}`
    )
    .join("\n\n---\n\n");

  const prompt = `QUESTION:\n${question}\n\nRETRIEVED CASE FILE CHUNKS (TOP ${scored.length}):\n\n${contextBlocks}\n\nRespond strictly using the JSON schema.`;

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

  // 6. Verify every citation quote exists verbatim in its referenced chunk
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

  // 7. Apply abstain rule when sufficient_evidence is false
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
        typeof parsed.answer === "string" && parsed.answer.trim().length > 0
          ? parsed.answer.trim()
          : undefined,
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

  // 8. Mark "unverified" if any quote fails verification OR zero citations were supplied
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
