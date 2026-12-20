import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  cosineSimilarity,
  getCasePayload,
  isAuthOrKeyError,
  isDailyQuotaError,
} from "../server/forensics.ts";

describe("forensic query utilities", () => {
  it("calculates cosine similarity for matching, orthogonal, and empty vectors", () => {
    assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
    assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
    assert.equal(cosineSimilarity([], []), 0);
    assert.equal(cosineSimilarity([1], [1, 2]), 0);
    assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
  });

  it("recognizes authentication errors and leaves unrelated errors alone", () => {
    assert.equal(isAuthOrKeyError("API_KEY_INVALID"), true);
    assert.equal(isAuthOrKeyError("PERMISSION_DENIED"), true);
    assert.equal(isAuthOrKeyError("temporary network failure"), false);
  });

  it("recognizes daily quota failures separately from transient rate limits", () => {
    assert.equal(isDailyQuotaError("RESOURCE_EXHAUSTED: per day limit"), true);
    assert.equal(isDailyQuotaError("daily quota reached"), true);
    assert.equal(isDailyQuotaError("retry in 2h"), true);
    assert.equal(isDailyQuotaError("429 rate limit"), false);
  });
});

describe("case data contracts", () => {
  it("loads the complete case file and creates unique, non-empty evidence chunks", () => {
    const payload = getCasePayload();
    const chunkIds = payload.documents.flatMap((document) =>
      document.chunks.map((chunk) => chunk.chunk_id)
    );

    assert.equal(payload.documents.length, 14);
    assert.equal(payload.total_chunks, chunkIds.length);
    assert.ok(payload.total_chunks > payload.documents.length);
    assert.equal(new Set(chunkIds).size, chunkIds.length);
    assert.ok(payload.documents.every((document) => document.chunk_count > 0));
    assert.ok(
      payload.documents.every((document) =>
        document.chunks.every((chunk) => chunk.text.trim().length > 0)
      )
    );
  });

  it("keeps evaluation questions structurally complete and correctly categorized", async () => {
    const questions = JSON.parse(
      await readFile(new URL("../data/eval-questions.json", import.meta.url), "utf8")
    ) as Array<{
      id: string;
      type: string;
      question: string;
      expected_doc_ids: string[];
      expected_keywords_all: string[];
      expected_keywords_any: string[];
    }>;

    assert.equal(questions.length, 20);
    assert.equal(new Set(questions.map((question) => question.id)).size, questions.length);
    assert.deepEqual(
      [...new Set(questions.map((question) => question.type))].sort(),
      ["answerable", "contradiction", "unanswerable"]
    );
    assert.ok(
      questions.every(
        (question) =>
          question.question.trim().length > 0 &&
          Array.isArray(question.expected_doc_ids) &&
          Array.isArray(question.expected_keywords_all) &&
          Array.isArray(question.expected_keywords_any)
      )
    );
  });
});
