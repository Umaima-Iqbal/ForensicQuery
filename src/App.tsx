import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  Check,
  ChevronRight,
  Clock,
  FileDown,
  FileText,
  HelpCircle,
  History,
  Info,
  Loader2,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AnswerCard, type SplitDocRef } from "./components/AnswerCard";
import { DocumentListPanel } from "./components/DocumentListPanel";
import {
  DocumentReaderModal,
  SplitDocumentModal,
} from "./components/DocumentReaderModal";
import { EvalView } from "./components/EvalView";
import { EvidencePanel } from "./components/EvidencePanel";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { SuspectProfileView } from "./components/SuspectProfileView";
import { TimelineView } from "./components/TimelineView";
import type { CaseDocument, CasePayload, QueryResultPayload } from "./types";
import { exportInvestigationPdf } from "./utils/exportPdf";

type MobileTab = "documents" | "query" | "evidence";
type WorkspaceMode = "investigate" | "timeline" | "profile" | "eval";

interface IndexStatus {
  indexed: boolean;
  index_error?: string | null;
  total_chunks: number;
  cached_embeddings: number;
  embedding_model: string;
  generation_model: string;
  default_threshold: number;
  top_k: number;
}

const WORKSPACE_MODES: Array<{ id: WorkspaceMode; label: string }> = [
  { id: "investigate", label: "Investigate" },
  { id: "timeline", label: "Timeline" },
  { id: "profile", label: "Suspect Profile" },
  { id: "eval", label: "Eval" },
];

interface SuggestedQuestion {
  label: string;
  category: "Answerable" | "Contradiction" | "Unanswerable";
  question: string;
}

const SUGGESTED_QUESTIONS: SuggestedQuestion[] = [
  {
    label: "9:40–10:30 PM timeline",
    category: "Answerable",
    question: "What happened between 9:40 PM and 10:30 PM on October 22?",
  },
  {
    label: "Sana's late VPN login",
    category: "Answerable",
    question:
      "Why did Sana Tariq log in late on October 22, and did she access PROTO-X9?",
  },
  {
    label: "Witness vs. log conflicts",
    category: "Contradiction",
    question:
      "What contradictions exist between the witness statements and the logs regarding Daniyal Rehan and whether the office was empty at 9 PM?",
  },
  {
    label: "Empty office vs. badge logs",
    category: "Contradiction",
    question:
      "Does the witness statement claiming the office was empty at 9 PM agree with the access badge logs?",
  },
  {
    label: "Car, bank & address",
    category: "Unanswerable",
    question:
      "What is Daniyal Rehan's car license plate number, bank balance, phone records, and home address?",
  },
  {
    label: "Missing USB location",
    category: "Unanswerable",
    question:
      "Where is the missing unregistered USB flash drive currently located and what is its serial number?",
  },
];

const SUGGESTION_BADGE_CLASS: Record<SuggestedQuestion["category"], string> = {
  Answerable: "text-verified",
  Contradiction: "text-conflict",
  Unanswerable: "text-abstain",
};

interface DemoStep {
  number: number;
  title: string;
  badge: string;
  badgeClass: string;
  detail: string;
  mode: WorkspaceMode;
  question: string | null;
}

const DEMO_STEPS: DemoStep[] = [
  {
    number: 1,
    title: "Verified answer",
    badge: "Verified",
    badgeClass: "border-verified-border bg-verified-bg text-verified",
    detail:
      "Asks why Sana Tariq logged in late to show verbatim quote verification and linked citations.",
    mode: "investigate",
    question:
      "Why did Sana Tariq log in late on October 22, and did she access PROTO-X9?",
  },
  {
    number: 2,
    title: "Conflict detection",
    badge: "Conflict",
    badgeClass: "border-conflict-border bg-conflict-bg text-conflict",
    detail:
      "Compares witness statements against badge and CCTV logs so both conflicting versions appear side by side.",
    mode: "investigate",
    question:
      "What contradictions exist between the witness statements and the logs regarding Daniyal Rehan and whether the office was empty at 9 PM?",
  },
  {
    number: 3,
    title: "Honest abstention",
    badge: "Abstain",
    badgeClass: "border-abstain-border bg-abstain-bg text-abstain",
    detail:
      "Asks for personal details missing from the case file to show the abstention guard in action.",
    mode: "investigate",
    question:
      "What is Daniyal Rehan's car license plate number, bank balance, phone records, and home address?",
  },
  {
    number: 4,
    title: "Evaluation benchmark",
    badge: "Eval",
    badgeClass: "border-amber/40 bg-elevated text-amber",
    detail:
      "Opens the Evaluation tab where all 20 benchmark questions measure accuracy, conflicts, and abstentions.",
    mode: "eval",
    question: null,
  },
];

const LOADING_STEPS = [
  "Searching case file",
  "Reading excerpts",
  "Verifying quotes",
] as const;

const MAX_429_RETRIES = 2;
const RETRY_429_SECONDS = 10;

function getThresholdCaption(value: number): string {
  if (value >= 0.7) return "Strict: fewer answers, more abstains";
  if (value <= 0.45) return "Loose: more answers, higher risk";
  return "Balanced: standard grounding";
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export default function App() {
  const [caseData, setCaseData] = useState<CasePayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingCase, setLoadingCase] = useState(true);
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null);
  const [showAboutRun, setShowAboutRun] = useState(false);

  const [workspaceMode, setWorkspaceMode] =
    useState<WorkspaceMode>("investigate");
  const [mobileTab, setMobileTab] = useState<MobileTab>("query");

  const [question, setQuestion] = useState("");
  const [threshold, setThreshold] = useState(0.55);
  const [showThresholdControls, setShowThresholdControls] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [demoStepIndex, setDemoStepIndex] = useState<number | null>(null);

  const [results, setResults] = useState<QueryResultPayload[]>([]);
  const [selectedQueryId, setSelectedQueryId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number | null>(null);
  const [queryError, setQueryError] = useState<{
    message: string;
    question: string;
  } | null>(null);

  const [focusedChunkId, setFocusedChunkId] = useState<string | null>(null);
  const [readerState, setReaderState] = useState<{
    document: CaseDocument;
    chunkId?: string;
    quote?: string;
  } | null>(null);
  const [splitState, setSplitState] = useState<{
    left: {
      document: CaseDocument;
      chunkId?: string | null;
      quote?: string | null;
    };
    right: {
      document: CaseDocument;
      chunkId?: string | null;
      quote?: string | null;
    };
    topic?: string;
  } | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastSubmittedQuestionRef = useRef<string | null>(null);

  const loadCase = useCallback(async () => {
    try {
      setLoadingCase(true);
      setLoadError(null);
      const res = await fetch("/api/case");
      if (!res.ok) {
        throw new Error("Could not load case documents from the server.");
      }
      const data: CasePayload = await res.json();
      setCaseData(data);
      setThreshold(data.default_threshold);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load the case file right now."
      );
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  // Poll /api/status until embeddings are cached
  useEffect(() => {
    let active = true;
    let timer: number | undefined;

    const pollStatus = async () => {
      try {
        const res = await fetch("/api/status");
        if (!res.ok) return;
        const data: IndexStatus = await res.json();
        if (!active) return;
        setIndexStatus(data);
        if (!data.indexed) {
          timer = window.setTimeout(pollStatus, data.index_error ? 10000 : 3000);
        }
      } catch {
        if (active) {
          timer = window.setTimeout(pollStatus, 4000);
        }
      }
    };

    pollStatus();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  // Global keyboard shortcuts: '/' focuses input, 'Esc' closes panels/modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (splitState) {
          setSplitState(null);
        } else if (readerState) {
          setReaderState(null);
        } else if (showShortcuts) {
          setShowShortcuts(false);
        } else if (showHistory) {
          setShowHistory(false);
        } else if (showAboutRun) {
          setShowAboutRun(false);
        } else if (showThresholdControls) {
          setShowThresholdControls(false);
        }
        return;
      }

      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        const isEditable =
          tag === "input" ||
          tag === "textarea" ||
          tag === "select" ||
          Boolean(target?.isContentEditable);
        if (
          !isEditable &&
          !splitState &&
          !readerState &&
          !showShortcuts &&
          !showHistory &&
          !showAboutRun
        ) {
          e.preventDefault();
          setWorkspaceMode("investigate");
          setMobileTab("query");
          window.setTimeout(() => textareaRef.current?.focus(), 0);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    splitState,
    readerState,
    showShortcuts,
    showHistory,
    showAboutRun,
    showThresholdControls,
  ]);

  // Advance step-by-step loading indicator
  useEffect(() => {
    if (!submitting) {
      setLoadingStep(0);
      return;
    }
    setLoadingStep(0);
    const t1 = window.setTimeout(() => setLoadingStep(1), 900);
    const t2 = window.setTimeout(() => setLoadingStep(2), 2100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [submitting]);

  const activeResult = useMemo(() => {
    if (results.length === 0) return null;
    if (selectedQueryId) {
      return (
        results.find((r) => r.query_id === selectedQueryId) ??
        results[results.length - 1]
      );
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

  const handleStopQuery = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setRetryCountdown(null);
    setSubmitting(false);
    setPendingQuestion(null);
  }, []);

  const handleSubmit = useCallback(
    async (rawText?: string, overrideThreshold?: number) => {
      const text = (rawText ?? question).trim();
      if (!text || submitting) return;

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const usedThreshold = overrideThreshold ?? threshold;

      lastSubmittedQuestionRef.current = text;
      setWorkspaceMode("investigate");
      setQueryError(null);
      setRetryCountdown(null);
      setSubmitting(true);
      setPendingQuestion(text);
      setShowSuggestions(false);
      setQuestion("");
      setMobileTab("query");
      scrollToLatest();

      try {
        for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
          const res = await fetch("/api/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question: text, threshold: usedThreshold }),
            signal: controller.signal,
          });

          if (res.status === 429 && attempt < MAX_429_RETRIES) {
            for (let sec = RETRY_429_SECONDS; sec > 0; sec--) {
              setRetryCountdown(sec);
              await sleepWithAbort(1000, controller.signal);
            }
            setRetryCountdown(null);
            continue;
          }

          const payload = await res.json();
          if (!res.ok) {
            const msg =
              typeof payload?.error === "string"
                ? payload.error
                : res.status === 429
                  ? "Server is busy due to rate limits. Please wait a moment and retry."
                  : "Query could not be completed.";
            throw new Error(msg);
          }

          const result = payload as QueryResultPayload;
          setResults((prev) => [...prev, result]);
          setSelectedQueryId(result.query_id);
          setFocusedChunkId(null);
          scrollToLatest();
          break;
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setQueryError({
          message:
            err instanceof Error
              ? err.message
              : "Something went wrong while running the query.",
          question: text,
        });
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setRetryCountdown(null);
        setSubmitting(false);
        setPendingQuestion(null);
        textareaRef.current?.focus();
      }
    },
    [question, submitting, threshold, scrollToLatest]
  );

  // Guided Demo Mode handlers
  const handleStartDemo = useCallback(() => {
    setShowAboutRun(false);
    setShowHistory(false);
    setShowShortcuts(false);
    setDemoStepIndex(0);
    const firstStep = DEMO_STEPS[0];
    setWorkspaceMode(firstStep.mode);
    setMobileTab("query");
    if (firstStep.question) {
      handleSubmit(firstStep.question);
    }
  }, [handleSubmit]);

  const handleNextDemoStep = useCallback(() => {
    if (demoStepIndex === null || submitting) return;
    const nextIdx = demoStepIndex + 1;
    if (nextIdx >= DEMO_STEPS.length) {
      setDemoStepIndex(null);
      return;
    }
    const step = DEMO_STEPS[nextIdx];
    setDemoStepIndex(nextIdx);
    setWorkspaceMode(step.mode);
    if (step.mode === "investigate") {
      setMobileTab("query");
    }
    if (step.question) {
      handleSubmit(step.question);
    }
  }, [demoStepIndex, submitting, handleSubmit]);

  const handleExitDemo = useCallback(() => {
    handleStopQuery();
    setDemoStepIndex(null);
  }, [handleStopQuery]);

  const handleCitationClick = useCallback((chunkId: string) => {
    setWorkspaceMode("investigate");
    setFocusedChunkId(chunkId);
    setMobileTab("evidence");
  }, []);

  const handleFocusConsumed = useCallback(() => {
    setFocusedChunkId(null);
  }, []);

  const handleOpenDocument = useCallback((doc: CaseDocument) => {
    setReaderState({ document: doc });
  }, []);

  const handleOpenEvalResult = useCallback((result: QueryResultPayload) => {
    setResults((prev) =>
      prev.some((r) => r.query_id === result.query_id)
        ? prev
        : [...prev, result]
    );
    setSelectedQueryId(result.query_id);
    setFocusedChunkId(null);
    setShowSuggestions(false);
    setWorkspaceMode("investigate");
    setMobileTab("query");
  }, []);

  const handleOpenDocId = useCallback(
    (docId: string) => {
      if (!caseData) return;
      const doc = caseData.documents.find((d) => d.doc_id === docId);
      if (doc) setReaderState({ document: doc });
    },
    [caseData]
  );

  const handleOpenDocAtLine = useCallback(
    (docId: string, searchPhrase?: string) => {
      if (!caseData) return;
      const doc = caseData.documents.find((d) => d.doc_id === docId);
      if (doc) {
        setReaderState({ document: doc, quote: searchPhrase });
      }
    },
    [caseData]
  );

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

  const handleOpenSplitDocs = useCallback(
    (leftRef: SplitDocRef, rightRef: SplitDocRef, topic?: string) => {
      if (!caseData) return;
      const leftDoc = caseData.documents.find((d) => d.doc_id === leftRef.docId);
      const rightDoc = caseData.documents.find(
        (d) => d.doc_id === rightRef.docId
      );
      if (leftDoc && rightDoc) {
        setSplitState({
          left: {
            document: leftDoc,
            chunkId: leftRef.chunkId,
            quote: leftRef.quote,
          },
          right: {
            document: rightDoc,
            chunkId: rightRef.chunkId,
            quote: rightRef.quote,
          },
          topic,
        });
      }
    },
    [caseData]
  );

  const handleFeedback = useCallback(
    (queryId: string, feedback: "up" | "down" | null) => {
      setResults((prev) =>
        prev.map((r) => (r.query_id === queryId ? { ...r, feedback } : r))
      );
    },
    []
  );

  const handleSelectHistoryResult = useCallback((queryId: string) => {
    setSelectedQueryId(queryId);
    setFocusedChunkId(null);
    setWorkspaceMode("investigate");
    setMobileTab("query");
  }, []);

  const handleOpenConflictFromTimeline = useCallback(
    (conflictQuestion: string) => {
      handleSubmit(conflictQuestion);
    },
    [handleSubmit]
  );

  const handleResetSession = useCallback(() => {
    handleStopQuery();
    setDemoStepIndex(null);
    setResults([]);
    setSelectedQueryId(null);
    setQueryError(null);
    setFocusedChunkId(null);
    setShowSuggestions(true);
    setMobileTab("query");
    setWorkspaceMode("investigate");
  }, [handleStopQuery]);

  const handleExportPdf = useCallback(() => {
    if (results.length === 0) return;
    exportInvestigationPdf(caseData, results);
  }, [caseData, results]);

  const handleExportSinglePdf = useCallback(
    (singleResult: QueryResultPayload) => {
      exportInvestigationPdf(caseData, [singleResult]);
    },
    [caseData]
  );

  const lastQuestion =
    activeResult?.question ?? lastSubmittedQuestionRef.current ?? null;
  const thresholdCaption = getThresholdCaption(threshold);
  const currentDemoStep =
    demoStepIndex !== null ? DEMO_STEPS[demoStepIndex] : null;
  const isIndexed = Boolean(indexStatus?.indexed);
  const indexError = !isIndexed ? (indexStatus?.index_error ?? null) : null;
  const embeddingModelName =
    indexStatus?.embedding_model ?? caseData?.embedding_model ?? "—";
  const generationModelName =
    indexStatus?.generation_model ?? caseData?.generation_model ?? "—";

  return (
    <div className="glow-workbench-bg flex h-[100dvh] w-full flex-col overflow-hidden text-ink">
      {/* Permanent disclaimer banner — always visible on every screen including mobile */}
      <div
        role="note"
        aria-label="Fictional data disclaimer"
        className="glow-banner shrink-0 px-2.5 py-1.5 text-center text-[11px] font-semibold tracking-wide text-white sm:text-[12px]"
      >
        Fictional data. AI output is a lead, not proof.
      </div>

      {/* Responsive header: clean single row on lg+, compact 2-row layout on mobile 360px/390px */}
      <header className="glow-surface relative z-20 shrink-0 border-b border-hairline px-2.5 py-1.5 sm:px-4 lg:flex lg:h-[62px] lg:items-center lg:justify-between lg:gap-3 lg:px-5 lg:py-0">
        {/* Brand + Index Status Pill */}
        <div className="flex min-w-0 items-center justify-between gap-2 lg:justify-start lg:gap-3">
          <span className="shrink-0 whitespace-nowrap font-serif text-[18px] font-bold tracking-tight text-ink sm:text-[21px]">
            ForensicQuery
          </span>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowAboutRun((v) => !v)}
              aria-expanded={showAboutRun}
              aria-label={
                isIndexed
                  ? "Index ready — open About this run details"
                  : indexError
                    ? "API key required — open About this run details"
                    : "Warming up — open About this run details"
              }
              className={`inline-flex min-h-[36px] sm:min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                isIndexed
                  ? "border-verified-border bg-verified-bg text-verified hover:border-verified"
                  : indexError
                    ? "border-unverified-border bg-unverified-bg text-unverified hover:border-unverified"
                    : "border-amber/35 bg-elevated text-amber hover:border-amber"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isIndexed
                    ? "bg-verified"
                    : indexError
                      ? "bg-unverified"
                      : "animate-pulse bg-amber"
                }`}
              />
              <span>
                {isIndexed
                  ? "Index ready"
                  : indexError
                    ? "API key required"
                    : "Warming up…"}
              </span>
              <Info className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </button>

            {/* Anchored "About this run" popover on sm+ */}
            {showAboutRun && (
              <>
                <div
                  className="fixed inset-0 z-40 hidden sm:block"
                  onClick={() => setShowAboutRun(false)}
                />
                <div
                  role="dialog"
                  aria-label="About this run"
                  className="hidden sm:block absolute left-0 top-full z-50 mt-2 w-72 rounded-lg border border-hairline-strong bg-surface p-4 text-left shadow-xl lg:left-0"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
                    <h2 className="font-serif text-[15px] font-semibold text-ink">
                      About this run
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowAboutRun(false)}
                      aria-label="Close About this run popover"
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {indexError && (
                    <p className="mt-2.5 rounded-md border border-unverified-border bg-unverified-bg px-2.5 py-2 text-[12px] leading-snug text-unverified">
                      {indexError}
                    </p>
                  )}
                  <dl className="mt-3 space-y-2 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Index status</dt>
                      <dd
                        className={`font-semibold ${
                          isIndexed
                            ? "text-verified"
                            : indexError
                              ? "text-unverified"
                              : "text-amber"
                        }`}
                      >
                        {isIndexed
                          ? "Index ready"
                          : indexError
                            ? "API key required"
                            : "Warming up…"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Cached chunks</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {indexStatus
                          ? `${indexStatus.cached_embeddings}/${indexStatus.total_chunks}`
                          : "—"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Embedding model</dt>
                      <dd className="truncate font-mono text-[11.5px] text-ink">
                        {embeddingModelName}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Generation model</dt>
                      <dd className="truncate font-mono text-[11.5px] text-ink">
                        {generationModelName}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-hairline/70 pt-2">
                      <dt className="text-ink-muted">Active threshold</dt>
                      <dd className="font-mono font-semibold tabular-nums text-amber">
                        {threshold.toFixed(2)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Top-K retrieved</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {indexStatus?.top_k ?? 5}
                      </dd>
                    </div>
                  </dl>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Desktop Workspace Mode Switcher (lg+) */}
        <nav
          aria-label="Workspace view"
          className="hidden shrink-0 items-center gap-1 rounded-md border border-hairline bg-canvas p-0.5 lg:flex"
        >
          {WORKSPACE_MODES.map((mode) => {
            const active = workspaceMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setWorkspaceMode(mode.id)}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded px-3 text-[12.5px] font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-amber xl:px-3.5 ${
                  active
                    ? "glow-cta font-semibold text-white"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </nav>

        {/* Action buttons row (wraps neatly into row 2 on narrow mobile) */}
        <div className="mt-1 flex items-center justify-between gap-1.5 border-t border-hairline/60 pt-1 lg:mt-0 lg:justify-end lg:gap-2 lg:border-t-0 lg:pt-0">
          <button
            type="button"
            onClick={handleStartDemo}
            disabled={submitting && demoStepIndex === null}
            aria-label="Start guided Demo mode"
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12.5px] font-semibold transition-colors disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-3 ${
              demoStepIndex !== null
                ? "border-amber bg-elevated text-amber"
                : "border-amber/40 bg-surface text-amber hover:border-amber hover:bg-elevated"
            }`}
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Demo mode</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              aria-label={`Open session history (${results.length} queries)`}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-hairline bg-surface px-2 text-[12.5px] font-medium text-ink transition-colors hover:border-amber hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-3"
            >
              <History className="h-4 w-4 text-amber" aria-hidden="true" />
              <span className="hidden xl:inline">History</span>
              {results.length > 0 && (
                <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber">
                  {results.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={results.length === 0}
              aria-label="Export PDF report"
              title={
                results.length === 0
                  ? "Ask at least one question to export a report"
                  : "Export investigation thread and citations as PDF"
              }
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-amber/40 bg-surface px-2 text-[12.5px] font-semibold text-amber shadow-sm transition-colors hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-3"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">Export PDF</span>
            </button>

            <button
              type="button"
              onClick={handleResetSession}
              disabled={
                results.length === 0 &&
                !queryError &&
                !submitting &&
                demoStepIndex === null
              }
              aria-label="Reset session"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-hairline bg-surface px-2 text-[12.5px] font-medium text-ink transition-colors hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-2.5"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span className="hidden 2xl:inline">Reset</span>
            </button>
          </div>
        </div>
      </header>

      {/* Guided Demo Mode Step Bar */}
      {currentDemoStep && (
        <div
          role="region"
          aria-label="Guided demo mode"
          className="shrink-0 border-b border-amber/30 bg-elevated px-3 py-2.5 sm:px-5"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-amber">
                  Demo {currentDemoStep.number} of {DEMO_STEPS.length}
                </span>
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${currentDemoStep.badgeClass}`}
                >
                  {currentDemoStep.badge}
                </span>
                <span className="text-[13.5px] font-semibold text-ink">
                  {currentDemoStep.title}
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] leading-snug text-ink-secondary">
                {currentDemoStep.detail}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleExitDemo}
                aria-label="Exit demo mode"
                className="inline-flex min-h-[44px] items-center rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-medium text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                Exit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleNextDemoStep}
                aria-label={
                  currentDemoStep.number === DEMO_STEPS.length
                    ? "Finish demo mode"
                    : "Next demo step"
                }
                className="glow-cta inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Running…</span>
                  </>
                ) : (
                  <>
                    <span>
                      {currentDemoStep.number === DEMO_STEPS.length
                        ? "Finish"
                        : "Next"}
                    </span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {loadError && !loadingCase ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-unverified-border bg-unverified-bg p-6 text-center">
            <AlertCircle
              className="mx-auto h-7 w-7 text-unverified"
              aria-hidden="true"
            />
            <h2 className="mt-3 font-serif text-[20px] font-semibold text-ink">
              Unable to load case file
            </h2>
            <p className="mt-1.5 text-[14px] text-ink-secondary">{loadError}</p>
            <button
              type="button"
              onClick={loadCase}
              className="glow-cta mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md px-5 text-[13.5px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry loading
            </button>
          </div>
        </div>
      ) : workspaceMode === "timeline" ? (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <TimelineView
            documents={caseData?.documents ?? []}
            onOpenDocId={handleOpenDocId}
            onOpenDocAtLine={handleOpenDocAtLine}
            onOpenConflict={handleOpenConflictFromTimeline}
          />
        </div>
      ) : workspaceMode === "profile" ? (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <SuspectProfileView
            documents={caseData?.documents ?? []}
            onOpenDocId={handleOpenDocId}
          />
        </div>
      ) : workspaceMode === "eval" ? (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <EvalView
            defaultThreshold={threshold}
            onOpenInQueryView={handleOpenEvalResult}
          />
        </div>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* LEFT PANEL: Case Documents + People & Items Entity Filter */}
          <div
            className={`h-full min-h-0 min-w-0 w-full shrink-0 lg:block lg:w-[276px] lg:border-r lg:border-hairline xl:w-[304px] ${
              mobileTab === "documents" ? "block" : "hidden"
            }`}
          >
            <DocumentListPanel
              caseId={caseData?.case_id ?? "Loading..."}
              caseTitle={caseData?.case_title ?? "Case file"}
              documents={caseData?.documents ?? []}
              totalChunks={caseData?.total_chunks ?? 0}
              citedDocCounts={citedDocCounts}
              activeDocId={readerState?.document.doc_id ?? null}
              selectedEntity={selectedEntity}
              onSelectEntity={setSelectedEntity}
              loading={loadingCase}
              onSelectDocument={handleOpenDocument}
            />
          </div>

          {/* CENTER PANEL */}
          <main
            aria-label="Investigation query thread"
            className={`flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent ${
              mobileTab === "query" ? "flex" : "hidden lg:flex"
            }`}
          >
            <div className="scroll-pane flex-1 overflow-x-hidden overflow-y-auto px-3 py-4 sm:px-6 sm:py-5 lg:px-8">
              <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-5">
                {results.length === 0 && !submitting ? (
                  <div className="py-5 sm:py-12">
                    <p className="font-mono text-[12px] tabular-nums text-amber">
                      {caseData?.case_id ?? "NX-IR-2026-1022"} ·{" "}
                      {caseData?.documents.length ?? 14} exhibits ·{" "}
                      {caseData?.total_chunks ?? "—"} chunks
                    </p>
                    <h1
                      className="mt-2 font-serif text-[26px] font-semibold leading-tight tracking-tight text-ink sm:text-[36px]"
                      style={{ textWrap: "balance" }}
                    >
                      Ask a question to begin
                    </h1>
                    <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-ink-secondary sm:text-[15.5px]">
                      {caseData?.case_subtitle ??
                        "Search the Nexora Labs fictional case file using semantic retrieval, verbatim quote verification, conflict detection, and abstention guards."}
                    </p>

                    <div className="mt-7 grid grid-cols-2 gap-2.5 border-t border-hairline pt-5 sm:grid-cols-4 sm:gap-3">
                      <div className="rounded-md border border-verified-border bg-verified-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-verified">
                          Verified
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Exact quote matched
                        </p>
                      </div>
                      <div className="rounded-md border border-conflict-border bg-conflict-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-conflict">
                          Conflict
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Sources disagree
                        </p>
                      </div>
                      <div className="rounded-md border border-unverified-border bg-unverified-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-unverified">
                          Unverified
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Quote mismatch alert
                        </p>
                      </div>
                      <div className="rounded-md border border-abstain-border bg-abstain-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-abstain">
                          Abstain
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Insufficient evidence
                        </p>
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
                        onSelect={() => setSelectedQueryId(result.query_id)}
                        onCitationClick={handleCitationClick}
                        onOpenSplitDocs={handleOpenSplitDocs}
                        onExportSinglePdf={handleExportSinglePdf}
                        onFeedback={handleFeedback}
                      />
                    ))}

                    {submitting && pendingQuestion && (
                      <div className="space-y-3">
                        <div className="ml-auto max-w-[88%] rounded-lg border border-hairline bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed text-ink sm:max-w-[78%]">
                          {pendingQuestion}
                        </div>

                        <div
                          role="status"
                          aria-live="polite"
                          className="rounded-lg border border-amber/40 bg-surface px-4 py-4 sm:px-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]">
                              {LOADING_STEPS.map((step, idx) => {
                                const done = idx < loadingStep;
                                const active =
                                  idx === loadingStep && retryCountdown === null;
                                return (
                                  <div
                                    key={step}
                                    className="flex items-center gap-1.5"
                                  >
                                    {done ? (
                                      <Check
                                        className="h-4 w-4 text-verified"
                                        aria-hidden="true"
                                      />
                                    ) : active ? (
                                      <Loader2
                                        className="h-4 w-4 animate-spin text-amber"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <span
                                        className="h-2 w-2 rounded-full bg-hairline-strong"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span
                                      className={
                                        done
                                          ? "font-medium text-verified"
                                          : active
                                            ? "font-semibold text-amber"
                                            : "text-ink-muted"
                                      }
                                    >
                                      {step}
                                    </span>
                                    {idx < LOADING_STEPS.length - 1 && (
                                      <span
                                        aria-hidden="true"
                                        className="ml-1 text-ink-muted"
                                      >
                                        →
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              onClick={handleStopQuery}
                              aria-label="Stop running query"
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline-strong bg-elevated px-3.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-unverified hover:text-unverified focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                            >
                              <Square
                                className="h-3.5 w-3.5 fill-current"
                                aria-hidden="true"
                              />
                              Stop
                            </button>
                          </div>

                          {retryCountdown !== null && (
                            <p className="mt-3 rounded-md border border-unverified-border bg-unverified-bg px-3 py-2 text-[13px] font-medium tabular-nums text-unverified">
                              Busy, retrying in {retryCountdown}{" "}
                              {retryCountdown === 1 ? "second" : "seconds"}…
                            </p>
                          )}

                          <div className="mt-4 animate-pulse space-y-2.5 border-t border-hairline pt-4">
                            <div className="h-4 w-11/12 rounded bg-elevated" />
                            <div className="h-4 w-full rounded bg-elevated" />
                            <div className="h-4 w-3/4 rounded bg-elevated" />
                            <div className="mt-3 flex gap-2 pt-1">
                              <div className="h-7 w-24 rounded bg-elevated" />
                              <div className="h-7 w-24 rounded bg-elevated" />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {queryError && (
                  <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-unverified-border bg-unverified-bg px-4 py-3.5 text-[14px] text-ink sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-5 w-5 shrink-0 text-unverified"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-unverified">
                          Query failed
                        </p>
                        <p className="mt-0.5 break-words text-[13.5px] text-ink-secondary">
                          {queryError.message}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSubmit(queryError.question)}
                      aria-label="Retry failed query"
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-unverified bg-canvas px-4 text-[13px] font-semibold text-unverified hover:bg-unverified/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}

                <div ref={threadEndRef} />
              </div>
            </div>

            {/* Bottom pinned composer — stays above mobile keyboard and bottom tab bar */}
            <div className="glow-surface shrink-0 border-t border-hairline px-3 py-2.5 sm:px-6 sm:py-3 lg:px-8">
              <div className="mx-auto max-w-3xl min-w-0">
                {showSuggestions && (
                  <div
                    aria-label="Suggested questions"
                    className="scroll-pane mb-2 flex gap-2 overflow-x-auto pb-1 sm:mb-2.5 sm:flex-wrap sm:overflow-visible sm:pb-0"
                  >
                    {SUGGESTED_QUESTIONS.map((item) => (
                      <button
                        key={item.question}
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmit(item.question)}
                        aria-label={`Ask ${item.category} question: ${item.question}`}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-medium text-ink-secondary shadow-sm transition-colors hover:border-amber hover:text-amber disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                      >
                        <span
                          className={`text-[10.5px] font-semibold uppercase tracking-wide ${SUGGESTION_BADGE_CLASS[item.category]}`}
                        >
                          {item.category === "Answerable"
                            ? "Ans"
                            : item.category === "Contradiction"
                              ? "Conf"
                              : "Abs"}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {showThresholdControls && (
                  <div className="mb-2.5 space-y-2.5 rounded-md border border-hairline bg-surface px-3 py-3 shadow-sm sm:mb-3 sm:px-3.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-[13px] text-ink-secondary">
                        <span className="font-medium text-ink">
                          Abstain similarity threshold:
                        </span>{" "}
                        <span className="font-mono font-semibold tabular-nums text-amber">
                          {threshold.toFixed(2)}
                        </span>
                        <span className="mt-0.5 block text-[12px] text-ink-muted sm:mt-0 sm:ml-2 sm:inline">
                          {thresholdCaption}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={0.9}
                        step={0.01}
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value))}
                        aria-label="Minimum cosine similarity threshold"
                        className="h-2 w-full accent-amber sm:w-40"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hairline/70 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          setThreshold(caseData?.default_threshold ?? 0.55)
                        }
                        aria-label="Reset similarity threshold to default"
                        className="inline-flex min-h-[44px] items-center rounded-md border border-hairline bg-elevated px-3 text-[12.5px] font-medium text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                      >
                        Reset to default
                      </button>
                      <button
                        type="button"
                        disabled={!lastQuestion || submitting}
                        onClick={() =>
                          lastQuestion && handleSubmit(lastQuestion, threshold)
                        }
                        aria-label="Re-run last question with current threshold"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber/50 bg-elevated px-3 text-[12.5px] font-semibold text-amber hover:border-amber hover:bg-amber hover:text-white disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Re-run with this threshold
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmit();
                  }}
                  className="flex items-end gap-2"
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
                      } else if (
                        e.key === "ArrowUp" &&
                        question.trim().length === 0 &&
                        lastQuestion
                      ) {
                        e.preventDefault();
                        setQuestion(lastQuestion);
                      }
                    }}
                    maxLength={600}
                    placeholder="Ask a question about the case file..."
                    aria-label="Case investigation question"
                    disabled={submitting}
                    className="max-h-28 min-h-[44px] min-w-0 flex-1 resize-none rounded-md border border-hairline-strong bg-surface px-3 py-2.5 text-[15px] leading-snug text-ink shadow-sm placeholder:text-ink-muted focus:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/25 disabled:opacity-60 sm:px-3.5"
                  />
                  {submitting ? (
                    <button
                      type="button"
                      onClick={handleStopQuery}
                      aria-label="Stop running query"
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-unverified bg-unverified-bg px-3.5 text-[14px] font-semibold text-unverified transition-colors hover:bg-unverified hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-4"
                    >
                      <Square
                        className="h-3.5 w-3.5 fill-current"
                        aria-hidden="true"
                      />
                      <span className="hidden sm:inline">Stop</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={question.trim().length === 0}
                      aria-label="Submit question"
                      className="glow-cta inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3.5 text-[14px] font-semibold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:px-4"
                    >
                      <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Ask</span>
                    </button>
                  )}
                </form>

                <div className="mt-1 flex items-center justify-between gap-2 text-[12px] text-ink-muted">
                  <div className="flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowThresholdControls((v) => !v)}
                      aria-expanded={showThresholdControls}
                      aria-label="Toggle similarity threshold controls"
                      className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap pr-2 text-ink-secondary hover:text-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <SlidersHorizontal
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">
                        Thr: {threshold.toFixed(2)}
                      </span>
                    </button>

                    {!showSuggestions && (
                      <button
                        type="button"
                        onClick={() => setShowSuggestions(true)}
                        aria-label="Show suggested questions"
                        className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap px-1.5 font-medium text-amber hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Suggestions</span>
                      </button>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[11px] tabular-nums">
                      {question.length}/600
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowShortcuts(true)}
                      aria-label="Show keyboard shortcuts"
                      title="Keyboard shortcuts"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-hairline bg-surface text-ink-secondary transition-colors hover:border-amber hover:text-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <HelpCircle className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </main>

          {/* RIGHT PANEL: Evidence */}
          <div
            className={`h-full min-h-0 min-w-0 w-full shrink-0 lg:block lg:w-[356px] lg:border-l lg:border-hairline xl:w-[404px] ${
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

      {/* Mobile Bottom Tab Bar (Docs / Query / Evidence / Timeline / Eval) — shrink-0 so it never overlaps content */}
      <nav
        aria-label="Mobile navigation"
        className="mobile-bottom-tabs glow-surface grid shrink-0 grid-cols-5 border-t border-hairline pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {(
          [
            {
              id: "docs",
              label: "Docs",
              icon: FileText,
              active:
                workspaceMode === "investigate" && mobileTab === "documents",
              onClick: () => {
                setWorkspaceMode("investigate");
                setMobileTab("documents");
              },
            },
            {
              id: "query",
              label: "Query",
              icon: MessageSquare,
              active: workspaceMode === "investigate" && mobileTab === "query",
              onClick: () => {
                setWorkspaceMode("investigate");
                setMobileTab("query");
              },
            },
            {
              id: "evidence",
              label: "Evidence",
              icon: ShieldCheck,
              badge: activeResult?.citations.length ?? 0,
              active:
                workspaceMode === "investigate" && mobileTab === "evidence",
              onClick: () => {
                setWorkspaceMode("investigate");
                setMobileTab("evidence");
              },
            },
            {
              id: "timeline",
              label: "Timeline",
              icon: Clock,
              active: workspaceMode === "timeline",
              onClick: () => setWorkspaceMode("timeline"),
            },
            {
              id: "eval",
              label: "Eval",
              icon: BarChart3,
              active: workspaceMode === "eval",
              onClick: () => setWorkspaceMode("eval"),
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={tab.onClick}
              aria-current={tab.active ? "page" : undefined}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 border-t-2 px-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber ${
                tab.active
                  ? "border-amber bg-elevated/70 font-semibold text-amber"
                  : "border-transparent text-ink-secondary hover:text-ink"
              }`}
            >
              <span className="relative">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                {"badge" in tab && tab.badge > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-2 -top-1 rounded-full bg-amber px-1 font-mono text-[9px] font-bold leading-[14px] text-white"
                  >
                    {tab.badge}
                  </span>
                )}
              </span>
              <span className="leading-tight">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile full-screen "About this run" sheet */}
      {showAboutRun && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-surface sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="About this run"
        >
          <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
            <h2 className="font-serif text-[20px] font-semibold text-ink">
              About this run
            </h2>
            <button
              type="button"
              onClick={() => setShowAboutRun(false)}
              aria-label="Close About this run sheet"
              className="flex h-11 w-11 items-center justify-center rounded-md border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">
            {indexError && (
              <p className="mb-4 rounded-md border border-unverified-border bg-unverified-bg px-3.5 py-2.5 text-[13px] leading-snug text-unverified">
                {indexError}
              </p>
            )}
            <dl className="divide-y divide-hairline text-[14px]">
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Index status</dt>
                <dd
                  className={`font-semibold ${
                    isIndexed
                      ? "text-verified"
                      : indexError
                        ? "text-unverified"
                        : "text-amber"
                  }`}
                >
                  {isIndexed
                    ? "Index ready"
                    : indexError
                      ? "API key required"
                      : "Warming up…"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Cached chunks</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {indexStatus
                    ? `${indexStatus.cached_embeddings}/${indexStatus.total_chunks}`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Embedding model</dt>
                <dd className="break-all text-right font-mono text-[13px] text-ink">
                  {embeddingModelName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Generation model</dt>
                <dd className="break-all text-right font-mono text-[13px] text-ink">
                  {generationModelName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Active threshold</dt>
                <dd className="font-mono font-semibold tabular-nums text-amber">
                  {threshold.toFixed(2)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-3.5">
                <dt className="text-ink-muted">Top-K retrieved</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {indexStatus?.top_k ?? 5}
                </dd>
              </div>
            </dl>
            <div className="mt-6 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode("profile");
                  setShowAboutRun(false);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-hairline bg-elevated px-4 text-[13.5px] font-semibold text-ink hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                Open Suspect Profile
              </button>
            </div>
          </div>
          <div className="border-t border-hairline bg-canvas p-4">
            <button
              type="button"
              onClick={() => setShowAboutRun(false)}
              className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated text-[14px] font-semibold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {readerState && (
        <DocumentReaderModal
          document={readerState.document}
          focusChunkId={readerState.chunkId}
          highlightQuote={readerState.quote}
          highlightEntity={selectedEntity}
          onClose={() => setReaderState(null)}
        />
      )}

      {splitState && (
        <SplitDocumentModal
          left={splitState.left}
          right={splitState.right}
          topic={splitState.topic}
          onClose={() => setSplitState(null)}
        />
      )}

      {showHistory && (
        <HistoryDrawer
          results={results}
          selectedQueryId={selectedQueryId}
          onSelectResult={handleSelectHistoryResult}
          onClose={() => setShowHistory(false)}
        />
      )}

      {showShortcuts && (
        <ShortcutsModal onClose={() => setShowShortcuts(false)} />
      )}
    </div>
  );
}
