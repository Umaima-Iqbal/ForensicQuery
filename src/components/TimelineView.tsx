import { AlertTriangle, Clock } from "lucide-react";
import type { CaseDocument } from "../types";

interface TimelineViewProps {
  documents: CaseDocument[];
  onOpenDocId: (docId: string) => void;
}

interface TimelineEvent {
  time: string;
  title: string;
  detail: string;
  sources: string[];
  conflict?: boolean;
  note?: string;
}

const OCT_22_TIMELINE: TimelineEvent[] = [
  {
    time: "18:15",
    title: "Sana Tariq exits building",
    detail:
      "EMP-311 badges out at Main Lobby Turnstile DR-01 and heads home prior to her approved remote QA window.",
    sources: ["DOC04", "DOC09"],
  },
  {
    time: "20:00",
    title: "Daniyal Rehan claims departure",
    detail:
      "In his witness statement, Daniyal Rehan states he left at 8:00 PM sharp and did not return. CCTV cameras N-01 and N-02 show no exit matching him at 20:00.",
    sources: ["DOC02", "DOC10"],
    conflict: true,
    note: "Conflict: claimed exit vs. CCTV & badge log",
  },
  {
    time: "21:00",
    title: "Security sweep claims empty office",
    detail:
      "Evening Desk Officer Farhan Siddiqui states the entire office floor was empty by 9:00 PM, before his 9:25–10:05 PM break in the storage alcove.",
    sources: ["DOC03"],
    conflict: true,
    note: "Conflict: witness statement vs. 21:40 badge entry",
  },
  {
    time: "21:40",
    title: "Badge entry — East Side Staff Door (EMP-204)",
    detail:
      "Badge log records Daniyal Rehan entering DR-02 at 21:40:12 and Lab Wing B (DR-04) at 21:42:37. Camera E-04 and L-03 show a matching profile in a charcoal jacket.",
    sources: ["DOC09", "DOC10"],
    conflict: true,
    note: "Contradicts both 20:00 departure & 21:00 empty-office claims",
  },
  {
    time: "21:52",
    title: "Server login on LAB-WS-14 (drehan)",
    detail:
      "Local SSH session starts on srv-proto-01, lists /PROTO-X9/release-v4 at 21:54, and creates archive NX-V4-Prototype.tar.gz (4.82 GB) at 21:58.",
    sources: ["DOC08", "DOC12"],
  },
  {
    time: "22:05",
    title: "Late VPN login — Sana Tariq (JIRA-8821)",
    detail:
      "EMP-311 connects remotely via VPN-REMOTE-09 strictly to srv-qa-staging for manager-approved regression smoke testing. No PROTO-X9 access or USB events.",
    sources: ["DOC04", "DOC05", "DOC08", "DOC14"],
    note: "Approved maintenance window (non-incident context)",
  },
  {
    time: "22:15",
    title: "USB mass-storage write alert (DLP)",
    detail:
      "4.82 GB archive NX-V4-Prototype.tar.gz written to unregistered flash drive (USB_VID_0781_PID_5591) from LAB-WS-14. Temporary server archive deleted at 22:18.",
    sources: ["DOC01", "DOC08", "DOC12", "DOC13"],
  },
  {
    time: "22:30",
    title: "North Exit Corridor departure",
    detail:
      "Badge log records EMP-204 exiting DR-03 at 22:30:18. Camera N-02 captures matching charcoal jacket and dark messenger bag leaving the building.",
    sources: ["DOC09", "DOC10"],
    conflict: true,
    note: "Conflict: contradicts Daniyal's stated 8:00 PM departure",
  },
  {
    time: "22:42",
    title: "QA VPN session closes cleanly",
    detail:
      "After uploading JIRA-8821-results.json (64/64 tests passed), Sana Tariq closes her staging VPN session.",
    sources: ["DOC07", "DOC08", "DOC14"],
  },
];

export function TimelineView({ documents, onOpenDocId }: TimelineViewProps) {
  const validIds = new Set(documents.map((d) => d.doc_id));

  return (
    <div className="scroll-pane h-full w-full overflow-y-auto bg-transparent px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="border-b border-hairline pb-5">
          <p className="font-mono text-[12px] text-amber tabular-nums">
            October 22, 2026 · Local time (PKT / UTC+5)
          </p>
          <h1 className="mt-1.5 font-serif text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
            Case Chronology &amp; Conflicts
          </h1>
          <p className="mt-2 max-w-2xl text-[14.5px] leading-relaxed text-ink-secondary">
            Events reconstructed strictly from the fictional Nexora Labs
            documents. Select any source chip to open the full exhibit. Purple
            warning markers indicate statements contradicted by logs or CCTV.
          </p>
        </div>

        <ol className="relative mt-8 space-y-5 border-l border-hairline-strong pl-5 sm:pl-8">
          {OCT_22_TIMELINE.map((ev, idx) => (
            <li key={idx} className="relative">
              <span
                aria-hidden="true"
                className={`absolute -left-[27px] top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 bg-canvas sm:-left-[39px] ${
                  ev.conflict ? "border-conflict" : "border-amber"
                }`}
              />

              <article
                className={`rounded-lg border p-4 sm:p-5 ${
                  ev.conflict
                    ? "border-conflict-border bg-conflict-bg"
                    : "border-hairline bg-surface"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[13.5px] font-semibold text-amber tabular-nums">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {ev.time}
                    </span>
                    {ev.conflict && (
                      <span className="inline-flex items-center gap-1 rounded border border-conflict/50 bg-canvas/60 px-2 py-0.5 text-[11.5px] font-semibold text-conflict">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        Conflict
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {ev.sources.map((src) => (
                      <button
                        key={src}
                        type="button"
                        disabled={!validIds.has(src)}
                        onClick={() => onOpenDocId(src)}
                        className="inline-flex min-h-[44px] items-center rounded border border-hairline-strong bg-elevated px-3 font-mono text-[11.5px] font-medium text-ink transition-colors hover:border-amber hover:text-amber disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                      >
                        {src}
                      </button>
                    ))}
                  </div>
                </div>

                <h2 className="mt-2 font-serif text-[18px] font-semibold text-ink">
                  {ev.title}
                </h2>
                <p className="mt-1.5 text-[14px] leading-relaxed text-ink-secondary">
                  {ev.detail}
                </p>
                {ev.note && (
                  <p
                    className={`mt-2.5 text-[12.5px] font-medium ${
                      ev.conflict ? "text-conflict" : "text-ink-muted"
                    }`}
                  >
                    {ev.note}
                  </p>
                )}
              </article>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
