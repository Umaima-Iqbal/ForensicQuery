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

export interface CaseDocument {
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
  documents: CaseDocument[];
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
  feedback?: "up" | "down" | null;
}

export type EvalQuestionType = "answerable" | "contradiction" | "unanswerable";

export interface EvalQuestion {
  id: string;
  type: EvalQuestionType;
  question: string;
  expected_doc_ids: string[];
  expected_keywords_all?: string[];
  expected_keywords_any?: string[];
}
