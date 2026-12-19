import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  RotateCcw,
  SendHorizontal,
  SlidersHorizontal,
} from "lucide-react";
import { AnswerCard } from "./components/AnswerCard";
import { DocumentListPanel } from "./components/DocumentListPanel";
import { DocumentReaderModal } from "./components/DocumentReaderModal";
import { EvidencePanel } from "./components/EvidencePanel";
import type { CaseDocument, CasePayload, QueryResultPayload } from "./types";

type MobileTab = "documents" | "query" | "evidence";

const SUGGESTED_QUESTIONS = [
  "Are there contradictions between Martin Cole's interview and the badge access logs?",
  "What happened to Camera 4 on October 14, and does the IT ticket match Novak's claim?",
  "What did Officer Elena Vance observe near Vault Room B around 21:10?",
  "Where is the Calder Botanical Folio currently hidden and who drove the getaway vehicle?",
];

export default function App() {
  const [caseData, setCaseData] = useState<CasePayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingCase, setLoadingCase] = useState(true);

  const [question, setQuestion] = useState("");
  const [threshold, setThreshold] = useState(0.55);
  const [showThresholdControls, setShowThresholdControls] = useState(false);

  const [results, setResults] = useState<QueryResultPayload[]>([]);
  const [selectedQueryId, setSelectedQueryId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [mobileTab, setMobileTab] = useState<MobileTab>("query");
  const [focusedChunkId, setFocusedChunkId] = useState<string | null>(null);
  const [readerState, setReaderState] = useState<{
    document: CaseDocument;
    chunkId?: string;
    quote?: string;
  } | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    async function loadCase() {
      try {
        setLoadingCase(true);
        const res = await fetch("/api/case");
        if (!res.ok) {
          throw new Error("Could not load case documents.");
        }
        const data: CasePayload = await res.json();
        if (!active) return;
        setCaseData(data);
        setThreshold(data.default_threshold);
        setLoadError(null);
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Unable to load the case file right now."
        );
      } finally {
        if (active) setLoadingCase(false);
      }
    }
    loadCase();
    return () => {
      active = false;
    };
  }, []);

  const activeResult = useMemo(() => {
    if (results.length === 0) return null;
    if (selectedQueryId) {
      return results.find((r) => r.query_id === selectedQueryId) ?? results[results.length - 1];
    }
    return results[results.length - 1];
  }, [results, selectedQueryId]);

  const citedDocCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeResult) return map;
    for (const cit of activeResult.citations) {
      if (cit.doc_id) {
        map.set(cit.doc_id, (map.get(cit.doc_id) ?? 0) + 1);
      }
    }
    return map;
  }, [activeResult]);

  const scrollToLatest = useCallback(() => {
    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 60);
  }, []);

  const handleSubmit = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? question).trim();
      if (!text || submitting) return;

      setQueryError(null);
      setSubmitting(true);
      setPendingQuestion(text);
      if (!rawText) {
        setQuestion("");
      }
      setMobileTab("query");
      scrollToLatest();

      try {
        const res = await fetch("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, threshold }),
        });

        const payload = await res.json();
        if (!res.ok) {
          throw new Error(
            typeof payload?.error === "string"
              ? payload.error
              : "Query could not be completed."
          );
        }

        const result = payload as QueryResultPayload;
        setResults((prev) => [...prev, result]);
        setSelectedQueryId(result.query_id);
        setFocusedChunkId(null);
        scrollToLatest();
      } catch (err: unknown) {
        setQueryError(
          err instanceof Error
            ? err.message
            : "Something went wrong while running the query."
        );
      } finally {
        setSubmitting(false);
        setPendingQuestion(null);
        textareaRef.current?.focus();
      }
    },
    [question, submitting, threshold, scrollToLatest]
  );

  const handleCitationClick = useCallback((chunkId: string) => {
    setFocusedChunkId(chunkId);
    setMobileTab("evidence");
  }, []);

  const handleFocusConsumed = useCallback(() => {
    setFocusedChunkId(null);
  }, []);

  const handleOpenDocument = useCallback((doc: CaseDocument) => {
    setReaderState({ document: doc });
  }, []);

  const handleOpenDocumentChunk = useCallback(
    (docId: string, chunkId: string, quote?: string) => {
      if (!caseData) return;
      const doc = caseData.documents.find((d) => d.doc_id === docId);
      if (doc) {
        setReaderState({ document: doc, chunkId, quote });
      }
    },
    [caseData]
  );

  const handleResetSession = useCallback(() => {
    setResults([]);
    setSelectedQueryId(null);
    setQueryError(null);
    setFocusedChunkId(null);
    setMobileTab("query");
  }, []);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-canvas text-ink">
      {/* Permanent non-dismissible disclaimer banner */}
      <div
        role="note"
        aria-label="Legal and fictional data disclaimer"
        className="shrink-0 bg-ink px-3 py-1.5 text-center text-[11.5px] font-medium tracking-wide text-canvas sm:text-[12px]"
      >
        Fictional data. AI output is a lead, not proof.
      </div>

      {/* Single-row top bar */}
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b border-hairline bg-paper px-4 sm:px-5">
        <span className="font-serif text-[20px] font-semibold tracking-tight text-ink whitespace-nowrap shrink-0">
          ForensicQuery
        </span>

        {caseData && (
          <div className="hidden items-center gap-2 text-[12.5px] text-ink-muted md:flex tabular-nums whitespace-nowrap overflow-hidden">
            <span className="font-mono text-[12px] text-ink-secondary">
              {caseData.case_id}
            </span>
            <span aria-hidden="true">·</span>
            <span>{caseData.documents.length} documents</span>
            <span aria-hidden="true">·</span>
            <span>{caseData.total_chunks} chunks</span>
            <span aria-hidden="true">·</span>
            <span>Top-{caseData.top_k} cosine</span>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetSession}
            disabled={results.length === 0 && !queryError}
            className="flex min-h-[36px] items-center gap-1.5 rounded-md border border-hairline bg-paper px-3 py-1.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New session</span>
          </button>
        </div>
      </header>

      {/* Mobile & tablet panel switcher (< lg) */}
      <nav
        aria-label="Workspace panels"
        className="grid shrink-0 grid-cols-3 border-b border-hairline bg-paper lg:hidden"
      >
        {(
          [
            {
              id: "documents" as MobileTab,
              label: `Docs (${caseData?.documents.length ?? 0})`,
            },
            { id: "query" as MobileTab, label: "Query" },
            {
              id: "evidence" as MobileTab,
              label: `Evidence (${activeResult?.citations.length ?? 0})`,
            },
          ] as const
        ).map((item) => {
          const active = mobileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMobileTab(item.id)}
              className={`min-h-[44px] border-b-2 px-2 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? "border-navy text-navy"
                  : "border-transparent text-ink-secondary hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Main 3-panel workspace */}
      {loadingCase ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="flex items-center gap-2.5 text-[14px] text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-navy" aria-hidden="true" />
            <span>Loading case file documents...</span>
          </div>
        </div>
      ) : loadError || !caseData ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-5 text-center">
            <AlertCircle
              className="mx-auto h-6 w-6 text-[#991B1B]"
              aria-hidden="true"
            />
            <h2 className="mt-2 font-serif text-[18px] font-semibold text-[#7F1D1D]">
              Unable to load case file
            </h2>
            <p className="mt-1 text-[13.5px] text-[#991B1B]">
              {loadError ?? "Case documents are unavailable."}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* LEFT PANEL: Case Documents */}
          <div
            className={`h-full min-h-0 w-full shrink-0 lg:block lg:w-[276px] lg:border-r lg:border-hairline xl:w-[300px] ${
              mobileTab === "documents" ? "block" : "hidden"
            }`}
          >
            <DocumentListPanel
              caseId={caseData.case_id}
              caseTitle={caseData.case_title}
              documents={caseData.documents}
              totalChunks={caseData.total_chunks}
              citedDocCounts={citedDocCounts}
              activeDocId={readerState?.document.doc_id ?? null}
              onSelectDocument={handleOpenDocument}
            />
          </div>

          {/* CENTER PANEL: Question Box & Answer Cards */}
          <main
            aria-label="Investigation query thread"
            className={`flex h-full min-h-0 min-w-0 flex-1 flex-col bg-canvas ${
              mobileTab === "query" ? "flex" : "hidden lg:flex"
            }`}
          >
            <div className="scroll-pane flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {results.length === 0 && !submitting ? (
                  <div className="pt-4 sm:pt-10">
                    <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                      {caseData.case_id} · Opened {caseData.opened_date}
                    </p>
                    <h1
                      className="mt-2 font-serif text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[34px]"
                      style={{ textWrap: "balance" }}
                    >
                      {caseData.case_title}
                    </h1>
                    <p className="mt-2.5 max-w-[60ch] text-[15px] leading-relaxed text-ink-secondary">
                      {caseData.case_subtitle} Ask a focused question to retrieve
                      the top {caseData.top_k} matching excerpts, check for
                      cross-document conflicts, and verify every quoted claim.
                    </p>

                    <div className="mt-7 border-t border-hairline pt-5">
                      <h2 className="text-[12.5px] font-semibold text-ink-secondary">
                        Suggested investigative questions
                      </h2>
                      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {SUGGESTED_QUESTIONS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleSubmit(q)}
                            className="flex min-h-[56px] items-center rounded-lg border border-hairline bg-paper px-4 py-3 text-left text-[13.5px] leading-snug text-ink transition-colors duration-150 hover:border-navy hover:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {results.map((result) => (
                      <AnswerCard
                        key={result.query_id}
                        result={result}
                        isSelected={activeResult?.query_id === result.query_id}
                        onSelect={() => {
                          setSelectedQueryId(result.query_id);
                        }}
                        onCitationClick={handleCitationClick}
                      />
                    ))}

                    {submitting && pendingQuestion && (
                      <div className="space-y-3">
                        <div className="ml-auto max-w-[85%] rounded-lg border border-hairline bg-subtle px-4 py-2.5 text-[14px] leading-relaxed text-ink sm:max-w-[78%]">
                          {pendingQuestion}
                        </div>
                        <div className="rounded-lg border border-hairline bg-paper px-5 py-4">
                          <div className="flex items-center gap-2.5 text-[13.5px] text-ink-secondary">
                            <Loader2
                              className="h-4 w-4 animate-spin text-navy"
                              aria-hidden="true"
                            />
                            <span>
                              Embedding query, retrieving top {caseData.top_k}{" "}
                              chunks, and verifying verbatim citations...
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {queryError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13.5px] text-[#991B1B]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{queryError}</span>
                  </div>
                )}

                <div ref={threadEndRef} />
              </div>
            </div>

            {/* Bottom question composer */}
            <div className="shrink-0 border-t border-hairline bg-paper px-4 py-3 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl">
                {showThresholdControls && (
                  <div className="mb-3 flex flex-col gap-2 rounded-md border border-hairline bg-canvas px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-[12.5px] text-ink-secondary">
                      <span className="font-medium text-ink">
                        Abstain similarity threshold:
                      </span>{" "}
                      queries below{" "}
                      <span className="font-mono font-semibold text-navy tabular-nums">
                        {threshold.toFixed(2)}
                      </span>{" "}
                      return ABSTAIN immediately.
                    </div>
                    <div className="flex items-center gap-2.5">
                      <input
                        type="range"
                        min={0.2}
                        max={0.9}
                        step={0.01}
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value))}
                        aria-label="Minimum cosine similarity threshold"
                        className="h-2 w-32 accent-navy sm:w-36"
                      />
                      <button
                        type="button"
                        onClick={() => setThreshold(caseData.default_threshold)}
                        className="text-[12px] font-medium text-navy hover:underline whitespace-nowrap"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmit();
                  }}
                  className="flex items-end gap-2.5"
                >
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                    maxLength={600}
                    placeholder="Ask a question about the case file..."
                    aria-label="Case investigation question"
                    disabled={submitting}
                    className="max-h-32 min-h-[44px] flex-1 resize-none rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-[14.5px] leading-snug text-ink placeholder:text-ink-muted focus:border-navy focus:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-navy/20 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={submitting || question.trim().length === 0}
                    aria-label="Submit question"
                    className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md bg-navy px-4 py-2 text-[13.5px] font-medium text-white transition-colors duration-150 hover:bg-navy-hover disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-1 whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Ask</span>
                  </button>
                </form>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px] text-ink-muted">
                  <button
                    type="button"
                    onClick={() => setShowThresholdControls((v) => !v)}
                    className="flex items-center gap-1.5 text-ink-secondary hover:text-navy whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">
                      Threshold: {threshold.toFixed(2)}
                    </span>
                  </button>
                  <span className="hidden sm:inline">
                    Enter to send · Shift+Enter for new line
                  </span>
                  <span className="font-mono tabular-nums">
                    {question.length}/600
                  </span>
                </div>
              </div>
            </div>
          </main>

          {/* RIGHT PANEL: Evidence */}
          <div
            className={`h-full min-h-0 w-full shrink-0 lg:block lg:w-[348px] lg:border-l lg:border-hairline xl:w-[392px] ${
              mobileTab === "evidence" ? "block" : "hidden"
            }`}
          >
            <EvidencePanel
              activeResult={activeResult}
              focusedChunkId={focusedChunkId}
              onFocusConsumed={handleFocusConsumed}
              onOpenDocumentChunk={handleOpenDocumentChunk}
            />
          </div>
        </div>
      )}

      {readerState && (
        <DocumentReaderModal
          document={readerState.document}
          focusChunkId={readerState.chunkId}
          highlightQuote={readerState.quote}
          onClose={() => setReaderState(null)}
        />
      )}
    </div>
  );
}
