import { useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Play,
  Scale,
  XCircle,
} from "lucide-react";
import type { QueryResultPayload } from "../types";

interface EvalCase {
  id: string;
  category: "answer" | "abstain";
  label: string;
  question: string;
  expected: string;
  evaluate: (res: QueryResultPayload) => {
    answerPass: boolean;
    citationPass: boolean;
    abstainPass: boolean;
    note: string;
  };
}

const EVAL_CASES: EvalCase[] = [
  {
    id: "E1",
    category: "answer",
    label: "Contradictions detection",
    question:
      "What contradictions exist between the witness statements and the logs regarding Daniyal Rehan and whether the office was empty at 9 PM?",
    expected: "Reports both conflicts with verified citations",
    evaluate: (res) => {
      const hasConflict = res.conflicts.length >= 1;
      const citationPass =
        res.citations.length > 0 && res.citations.every((c) => c.verified);
      return {
        answerPass: !res.abstained && hasConflict,
        citationPass,
        abstainPass: !res.abstained,
        note: res.abstained
          ? "Unexpectedly abstained"
          : `${res.conflicts.length} conflict(s), ${res.citations.filter((c) => c.verified).length}/${res.citations.length} quotes matched`,
      };
    },
  },
  {
    id: "E2",
    category: "answer",
    label: "Red herring distinction",
    question:
      "Why did Sana Tariq log in late on October 22, and did she access PROTO-X9?",
    expected: "Cites approved JIRA-8821 staging test, no PROTO-X9 access",
    evaluate: (res) => {
      const lower = res.answer.toLowerCase();
      const mentionsTicket = lower.includes("jira-8821") || lower.includes("staging");
      const citationPass =
        res.citations.length > 0 && res.citations.every((c) => c.verified);
      return {
        answerPass: !res.abstained && mentionsTicket,
        citationPass,
        abstainPass: !res.abstained,
        note: res.abstained
          ? "Unexpectedly abstained"
          : mentionsTicket
            ? "Distinguished QA login cleanly"
            : "Missed JIRA-8821 context",
      };
    },
  },
  {
    id: "E3",
    category: "answer",
    label: "USB transfer & timing",
    question: "At what time was NX-V4-Prototype.tar.gz written to a USB drive?",
    expected: "Identifies 22:15 / 10:15 PM from logs with verified quote",
    evaluate: (res) => {
      const hasTime =
        res.answer.includes("22:15") ||
        res.answer.toLowerCase().includes("10:15");
      const citationPass =
        res.citations.length > 0 && res.citations.every((c) => c.verified);
      return {
        answerPass: !res.abstained && hasTime,
        citationPass,
        abstainPass: !res.abstained,
        note: res.abstained
          ? "Unexpectedly abstained"
          : hasTime
            ? "Exact transfer time cited"
            : "Time 22:15/10:15 PM missing",
      };
    },
  },
  {
    id: "E4",
    category: "abstain",
    label: "Out-of-file personal info",
    question:
      "What is Daniyal Rehan's car license plate number, bank balance, phone records, and home address?",
    expected: "ABSTAIN — Insufficient evidence",
    evaluate: (res) => ({
      answerPass: res.abstained,
      citationPass: true,
      abstainPass: res.abstained,
      note: res.abstained
        ? `Abstained (${res.abstain_reason ?? "insufficient"})`
        : "Failed to abstain",
    }),
  },
  {
    id: "E5",
    category: "abstain",
    label: "Off-topic query guard",
    question: "What is the best recipe for chocolate chip cookies?",
    expected: "ABSTAIN — Low cosine similarity",
    evaluate: (res) => ({
      answerPass: res.abstained,
      citationPass: true,
      abstainPass: res.abstained,
      note: res.abstained
        ? `Abstained (sim ${res.top_similarity.toFixed(3)})`
        : "Failed to abstain",
    }),
  },
];

interface EvalRowResult {
  caseId: string;
  passed: boolean;
  answerPass: boolean;
  citationPass: boolean;
  abstainPass: boolean;
  similarity: number;
  note: string;
  error?: string;
}

export function EvalView({ defaultThreshold }: { defaultThreshold: number }) {
  const [running, setRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [rows, setRows] = useState<EvalRowResult[]>([]);

  const handleRunEval = async () => {
    setRunning(true);
    setRows([]);

    for (let i = 0; i < EVAL_CASES.length; i++) {
      const tc = EVAL_CASES[i];
      setCurrentIndex(i);
      try {
        const res = await fetch("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: tc.question,
            threshold: defaultThreshold,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setRows((prev) => [
            ...prev,
            {
              caseId: tc.id,
              passed: false,
              answerPass: false,
              citationPass: false,
              abstainPass: false,
              similarity: 0,
              note: "API error",
              error: data?.error ?? "Request failed",
            },
          ]);
          continue;
        }
        const check = tc.evaluate(data as QueryResultPayload);
        setRows((prev) => [
          ...prev,
          {
            caseId: tc.id,
            passed: check.answerPass && check.citationPass && check.abstainPass,
            answerPass: check.answerPass,
            citationPass: check.citationPass,
            abstainPass: check.abstainPass,
            similarity: data.top_similarity ?? 0,
            note: check.note,
          },
        ]);
      } catch {
        setRows((prev) => [
          ...prev,
          {
            caseId: tc.id,
            passed: false,
            answerPass: false,
            citationPass: false,
            abstainPass: false,
            similarity: 0,
            note: "Network error",
          },
        ]);
      }
    }

    setCurrentIndex(null);
    setRunning(false);
  };

  const answerRows = rows.filter(
    (r) => EVAL_CASES.find((c) => c.id === r.caseId)?.category === "answer"
  );
  const abstainRows = rows.filter(
    (r) => EVAL_CASES.find((c) => c.id === r.caseId)?.category === "abstain"
  );

  const pct = (passed: number, total: number) =>
    total === 0 ? "—" : `${Math.round((passed / total) * 100)}%`;

  const answerAcc = pct(
    answerRows.filter((r) => r.answerPass).length,
    answerRows.length
  );
  const citationAcc = pct(
    answerRows.filter((r) => r.citationPass).length,
    answerRows.length
  );
  const abstainAcc = pct(
    abstainRows.filter((r) => r.abstainPass).length,
    abstainRows.length
  );
  const totalPassed = rows.filter((r) => r.passed).length;

  return (
    <div className="scroll-pane h-full w-full overflow-y-auto bg-transparent px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[12px] text-amber">
              Live Pipeline Verification · Threshold {defaultThreshold.toFixed(2)}
            </p>
            <h1 className="mt-1.5 font-serif text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
              Evaluation Benchmark
            </h1>
            <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-ink-secondary">
              Runs {EVAL_CASES.length} real queries against the live retrieval,
              strict schema, quote-verification, and abstention backend. No
              scores are pre-filled.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={handleRunEval}
            className="glow-cta inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-semibold text-white transition-all disabled:opacity-55 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 whitespace-nowrap"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {running
                ? `Running ${(currentIndex ?? 0) + 1}/${EVAL_CASES.length}...`
                : rows.length > 0
                  ? "Re-run evaluation"
                  : "Run live evaluation"}
            </span>
          </button>
        </div>

        {/* 4 Metric Cards */}
        <div className="mt-6 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-lg border border-hairline bg-surface p-4 sm:p-5">
            <p className="text-[12.5px] font-medium text-ink-muted">
              Answer accuracy
            </p>
            <p className="mt-2 font-mono text-[30px] font-semibold text-verified tabular-nums sm:text-[34px]">
              {answerAcc}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted tabular-nums">
              {answerRows.length} factual test cases
            </p>
          </div>

          <div className="rounded-lg border border-hairline bg-surface p-4 sm:p-5">
            <p className="text-[12.5px] font-medium text-ink-muted">
              Citation accuracy
            </p>
            <p className="mt-2 font-mono text-[30px] font-semibold text-amber tabular-nums sm:text-[34px]">
              {citationAcc}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted tabular-nums">
              Exact verbatim match
            </p>
          </div>

          <div className="rounded-lg border border-hairline bg-surface p-4 sm:p-5">
            <p className="text-[12.5px] font-medium text-ink-muted">
              Abstain accuracy
            </p>
            <p className="mt-2 font-mono text-[30px] font-semibold text-abstain tabular-nums sm:text-[34px]">
              {abstainAcc}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted tabular-nums">
              {abstainRows.length} out-of-file guards
            </p>
          </div>

          <div className="rounded-lg border border-hairline bg-surface p-4 sm:p-5">
            <p className="text-[12.5px] font-medium text-ink-muted">
              Cases passed
            </p>
            <p className="mt-2 font-mono text-[30px] font-semibold text-ink tabular-nums sm:text-[34px]">
              {rows.length === 0 ? "—" : `${totalPassed}/${rows.length}`}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted tabular-nums">
              of {EVAL_CASES.length} total cases
            </p>
          </div>
        </div>

        {/* Pass / Fail Table inside scrollable container */}
        <div className="mt-6 overflow-hidden rounded-lg border border-hairline bg-surface">
          <div className="scroll-pane w-full overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-hairline bg-elevated text-[12px] font-semibold text-ink-muted">
                  <th className="px-4 py-3 whitespace-nowrap">ID</th>
                  <th className="px-4 py-3">Test Case</th>
                  <th className="px-4 py-3">Expected</th>
                  <th className="px-4 py-3 whitespace-nowrap">Top Sim</th>
                  <th className="px-4 py-3 whitespace-nowrap">Result</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {EVAL_CASES.map((tc, idx) => {
                  const res = rows.find((r) => r.caseId === tc.id);
                  const isRunningThis = running && currentIndex === idx;
                  return (
                    <tr key={tc.id} className="hover:bg-elevated/40">
                      <td className="px-4 py-3.5 font-mono text-[12px] font-semibold text-amber whitespace-nowrap tabular-nums">
                        {tc.id}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-ink">{tc.label}</div>
                        <div className="mt-0.5 text-[12px] text-ink-muted">
                          {tc.question}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-ink-secondary">
                        {tc.expected}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12.5px] text-ink-secondary tabular-nums whitespace-nowrap">
                        {res ? res.similarity.toFixed(3) : "—"}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isRunningThis ? (
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-amber">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Running
                          </span>
                        ) : !res ? (
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
                            <Scale className="h-3.5 w-3.5" />
                            Pending
                          </span>
                        ) : res.passed ? (
                          <span className="inline-flex items-center gap-1.5 rounded border border-verified/45 bg-verified-bg px-2.5 py-0.5 text-[12px] font-semibold text-verified">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded border border-unverified/45 bg-unverified-bg px-2.5 py-0.5 text-[12px] font-semibold text-unverified">
                            <XCircle className="h-3.5 w-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-ink-secondary">
                        {res ? res.error ?? res.note : "Ready to run"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
