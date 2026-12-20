import { useState } from "react";
import { AlertTriangle, BookOpen, Clock } from "lucide-react";
import type { CaseDocument } from "../types";

interface TimelineViewProps {
  documents: CaseDocument[];
  onOpenDocId: (docId: string) => void;
  onOpenDocAtLine?: (docId: string, searchPhrase?: string) => void;
  onOpenConflict?: (topic: string) => void;
}

interface TimelineEvent {
  time: string;
  title: string;
  detail: string;
  sources: string[];
  people: string[];
  conflict?: boolean;
  conflictQuestion?: string;
  note?: string;
}

const PERSON_FILTERS = [
  "All",
  "Daniyal Rehan",
  "Sana Tariq",
  "Farhan Siddiqui",
] as const;

const OCT_22_TIMELINE: TimelineEvent[] = [
  {
    time: "18:15",
    title: "Sana Tariq exits building",
    detail:
      "EMP-311 badges out at Main Lobby Turnstile DR-01 and heads home prior to her approved remote QA window.",
    sources: ["DOC04", "DOC09"],
    people: ["Sana Tariq"],
  },
  {
    time: "20:00",
    title: "Daniyal Rehan claims departure",
    detail:
      "In his witness statement, Daniyal Rehan states he left at 8:00 PM sharp and did not return. CCTV cameras N-01 and N-02 show no exit matching him at 20:00.",
    sources: ["DOC02", "DOC10"],
    people: ["Daniyal Rehan"],
    conflict: true,
    conflictQuestion:
      "What contradiction exists between Daniyal Rehan's statement that he left at 8:00 PM and the CCTV and badge logs?",
    note: "Conflict: claimed exit vs. CCTV & badge log",
  },
  {
    time: "21:00",
    title: "Security sweep claims empty office",
    detail:
      "Evening Desk Officer Farhan Siddiqui states the entire office floor was empty by 9:00 PM, before his 9:25–10:05 PM break in the storage alcove.",
    sources: ["DOC03"],
    people: ["Farhan Siddiqui"],
    conflict: true,
    conflictQuestion:
      "What contradiction exists between Farhan Siddiqui's witness statement that the office was empty at 9:00 PM and the access logs?",
    note: "Conflict: witness statement vs. 21:40 badge entry",
  },
  {
    time: "21:40",
    title: "Badge entry — East Side Staff Door (EMP-204)",
    detail:
      "Badge log records Daniyal Rehan entering DR-02 at 21:40:12 and Lab Wing B (DR-04) at 21:42:37. Camera E-04 and L-03 show a matching profile in a charcoal jacket.",
    sources: ["DOC09", "DOC10"],
    people: ["Daniyal Rehan"],
    conflict: true,
    conflictQuestion:
      "What contradictions exist between the witness statements and the 21:40 badge entry for Daniyal Rehan?",
    note: "Contradicts both 20:00 departure & 21:00 empty-office claims",
  },
  {
    time: "21:52",
    title: "Server login on LAB-WS-14 (drehan)",
    detail:
      "Local SSH session starts on srv-proto-01, lists /PROTO-X9/release-v4 at 21:54, and creates archive NX-V4-Prototype.tar.gz (4.82 GB) at 21:58.",
    sources: ["DOC08", "DOC12"],
    people: ["Daniyal Rehan"],
  },
  {
    time: "22:05",
    title: "Late VPN login — Sana Tariq (JIRA-8821)",
    detail:
      "EMP-311 connects remotely via VPN-REMOTE-09 strictly to srv-qa-staging for manager-approved regression smoke testing. No PROTO-X9 access or USB events.",
    sources: ["DOC04", "DOC05", "DOC08", "DOC14"],
    people: ["Sana Tariq"],
    note: "Approved maintenance window (non-incident context)",
  },
  {
    time: "22:15",
    title: "USB mass-storage write alert (DLP)",
    detail:
      "4.82 GB archive NX-V4-Prototype.tar.gz written to unregistered flash drive (USB_VID_0781_PID_5591) from LAB-WS-14. Temporary server archive deleted at 22:18.",
    sources: ["DOC01", "DOC08", "DOC12", "DOC13"],
    people: ["Daniyal Rehan"],
  },
  {
    time: "22:30",
    title: "North Exit Corridor departure",
    detail:
      "Badge log records EMP-204 exiting DR-03 at 22:30:18. Camera N-02 captures matching charcoal jacket and dark messenger bag leaving the building.",
    sources: ["DOC09", "DOC10"],
    people: ["Daniyal Rehan"],
    conflict: true,
    conflictQuestion:
      "What contradiction exists between Daniyal Rehan's claimed 8:00 PM departure and the 22:30 exit badge and CCTV logs?",
    note: "Conflict: contradicts Daniyal's stated 8:00 PM departure",
  },
  {
    time: "22:42",
    title: "QA VPN session closes cleanly",
    detail:
      "After uploading JIRA-8821-results.json (64/64 tests passed), Sana Tariq closes her staging VPN session.",
    sources: ["DOC07", "DOC08", "DOC14"],
    people: ["Sana Tariq"],
  },
];

export function TimelineView({
  documents,
  onOpenDocId,
  onOpenDocAtLine,
  onOpenConflict,
}: TimelineViewProps) {
  const [selectedPerson, setSelectedPerson] =
    useState<(typeof PERSON_FILTERS)[number]>("All");
  const validIds = new Set(documents.map((d) => d.doc_id));

  const visibleEvents =
    selectedPerson === "All"
      ? OCT_22_TIMELINE
      : OCT_22_TIMELINE.filter((ev) => ev.people.includes(selectedPerson));

  const openSource = (docId: string, timePhrase?: string) => {
    if (!validIds.has(docId)) return;
    if (onOpenDocAtLine) {
      onOpenDocAtLine(docId, timePhrase);
    } else {
      onOpenDocId(docId);
    }
  };

  return (
    <div className="scroll-pane h-full w-full overflow-y-auto bg-transparent px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="border-b border-hairline pb-5">
          <p className="font-mono text-[12px] tabular-nums text-amber">
            October 22, 2026 · Local time (PKT / UTC+5)
          </p>
          <h1 className="mt-1.5 font-serif text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
            Case Chronology &amp; Conflicts
          </h1>
          <p className="mt-2 max-w-2xl text-[14.5px] leading-relaxed text-ink-secondary">
            Click any event to open its primary source at that timestamp. Filter
            by person, or select a purple conflict marker to open the conflict
            comparison.
          </p>

          {/* Person filter chips */}
          <div
            role="group"
            aria-label="Filter timeline events by person"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            {PERSON_FILTERS.map((person) => {
              const active = selectedPerson === person;
              const count =
                person === "All"
                  ? OCT_22_TIMELINE.length
                  : OCT_22_TIMELINE.filter((ev) => ev.people.includes(person))
                      .length;
              return (
                <button
                  key={person}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedPerson(person)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3.5 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                    active
                      ? "glow-cta border-transparent font-semibold text-white"
                      : "border-hairline bg-surface text-ink-secondary hover:border-amber hover:text-amber"
                  }`}
                >
                  <span>{person}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? "text-white/85" : "text-ink-muted"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <ol className="relative mt-8 space-y-5 border-l border-hairline-strong pl-5 sm:pl-8">
          {visibleEvents.map((ev, idx) => {
            const primaryDoc = ev.sources.find((s) => validIds.has(s));
            return (
              <li key={`${ev.time}-${idx}`} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[27px] top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 bg-canvas sm:-left-[39px] ${
                    ev.conflict ? "border-conflict" : "border-amber"
                  }`}
                />

                <article
                  role="button"
                  tabIndex={primaryDoc ? 0 : -1}
                  aria-label={`Open source ${primaryDoc ?? ""} for event at ${ev.time}: ${ev.title}`}
                  onClick={() => primaryDoc && openSource(primaryDoc, ev.time)}
                  onKeyDown={(e) => {
                    if (
                      primaryDoc &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      openSource(primaryDoc, ev.time);
                    }
                  }}
                  className={`cursor-pointer rounded-lg border p-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:p-5 ${
                    ev.conflict
                      ? "border-conflict-border bg-conflict-bg hover:border-conflict"
                      : "border-hairline bg-surface hover:border-amber/70"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[13.5px] font-semibold tabular-nums text-amber">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {ev.time}
                      </span>
                      {ev.conflict && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenConflict) {
                              onOpenConflict(
                                ev.conflictQuestion ??
                                  `What contradiction involves ${ev.title}?`
                              );
                            } else if (primaryDoc) {
                              openSource(primaryDoc, ev.time);
                            }
                          }}
                          aria-label={`Inspect conflict for ${ev.title}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-conflict/50 bg-surface px-2.5 text-[11.5px] font-semibold text-conflict transition-colors hover:bg-conflict hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                        >
                          <AlertTriangle
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Conflict — View
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {ev.sources.map((src) => (
                        <button
                          key={src}
                          type="button"
                          disabled={!validIds.has(src)}
                          onClick={(e) => {
                            e.stopPropagation();
                            openSource(src, ev.time);
                          }}
                          aria-label={`Open document ${src} at ${ev.time}`}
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

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-2.5">
                    {ev.note ? (
                      <p
                        className={`text-[12.5px] font-medium ${
                          ev.conflict ? "text-conflict" : "text-ink-muted"
                        }`}
                      >
                        {ev.note}
                      </p>
                    ) : (
                      <span className="text-[12px] text-ink-muted">
                        {ev.people.join(", ")}
                      </span>
                    )}
                    {primaryDoc && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-amber">
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Open {primaryDoc}
                      </span>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
