import { useMemo } from "react";
import {
  AlertTriangle,
  Briefcase,
  Database,
  KeyRound,
  Receipt,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import type { CaseDocument } from "../types";

interface SuspectProfileViewProps {
  documents: CaseDocument[];
  onOpenDocId: (docId: string) => void;
}

interface ParsedCsvData {
  headers: string[];
  rows: string[][];
}

function parseEmployeeCsv(
  doc: CaseDocument | undefined,
  empId: string,
  extraMatch?: string
): ParsedCsvData {
  if (!doc) return { headers: [], rows: [] };
  // Reconstruct full CSV across chunks (skipping repeated header lines after chunk 0)
  const allLines: string[] = [];
  doc.chunks.forEach((chunk, chunkIdx) => {
    const lines = chunk.text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (chunkIdx === 0) {
      allLines.push(...lines);
    } else if (lines.length > 1) {
      allLines.push(...lines.slice(1));
    }
  });

  if (allLines.length === 0) return { headers: [], rows: [] };
  const headers = allLines[0].split(",").map((h) => h.trim());
  const rows = allLines
    .slice(1)
    .map((line) => line.split(",").map((cell) => cell.trim()))
    .filter((cols) => {
      const joined = cols.join(" ").toLowerCase();
      return (
        joined.includes(empId.toLowerCase()) ||
        (extraMatch ? joined.includes(extraMatch.toLowerCase()) : false)
      );
    });

  return { headers, rows };
}

interface ContradictionCard {
  topic: string;
  versionALabel: string;
  versionAText: string;
  versionASources: string[];
  versionBLabel: string;
  versionBText: string;
  versionBSources: string[];
}

const KNOWN_CONTRADICTIONS: ContradictionCard[] = [
  {
    topic: "Stated 8:00 PM departure",
    versionALabel: "Witness Statement (Daniyal Rehan)",
    versionAText:
      '"I left at 8:00 PM sharp. I packed my messenger bag, shut down my monitor, and walked out before the evening rush died down."',
    versionASources: ["DOC02"],
    versionBLabel: "CCTV Summary & Badge Log",
    versionBText:
      "Cameras N-01 and N-02 show NO exit matching Daniyal Rehan at 20:00. Camera N-02 records a matching charcoal jacket and dark messenger bag exiting at 22:30:18 alongside an EMP-204 exit badge scan.",
    versionBSources: ["DOC09", "DOC10"],
  },
  {
    topic: "Returning & badge use after 8:00 PM",
    versionALabel: "Witness Statement (Daniyal Rehan)",
    versionAText:
      '"I did not swipe back in and I did not return to the building later that night." Also stated he did not lend his badge to anyone.',
    versionASources: ["DOC02"],
    versionBLabel: "Badge-Entry Log & CCTV Footage",
    versionBText:
      "EMP-204 scanned into East Side Staff Door (DR-02) at 21:40:12 and Lab Wing B (DR-04) at 21:42:37, then exited DR-04 at 22:28:51 and DR-03 at 22:30:18. Camera E-04 and L-03 recorded matching attire; facial glare noted on E-04.",
    versionBSources: ["DOC09", "DOC10"],
  },
  {
    topic: "Office occupancy at 9:00 PM",
    versionALabel: "Witness Statement (Farhan Siddiqui)",
    versionAText:
      '"The office was completely empty by 9:00 PM. I locked the inner reception divider and nobody remained at the engineering desks or inside the lab corridor."',
    versionASources: ["DOC03"],
    versionBLabel: "Badge-Entry Log & CCTV Summary",
    versionBText:
      "While no other employee appeared in Lab Wing B between 19:49 and 21:40, EMP-204 entered at 21:40:12 and walked into Lab Wing B at 21:42:40 while the lobby officer was away in the storage alcove (21:25–22:05).",
    versionBSources: ["DOC09", "DOC10"],
  },
  {
    topic: "Unregistered USB flash drive statement",
    versionALabel: "Witness Statement (Daniyal Rehan)",
    versionAText:
      '"I also don\'t carry unregistered USB drives on site." Stated he was not in the building after 8:00 PM.',
    versionASources: ["DOC02"],
    versionBLabel: "DLP Endpoint Note & P-Card Ledger",
    versionBText:
      "LAB-WS-14 logged a mount and 4.82 GB write to USB_VID_0781_PID_5591 at 22:14–22:17 under local console login drehan. Corporate card receipt TXN-88412 (Oct 21) shows EMP-204 bought a matching VID_0781_PID_5591 series 64GB flash drive without IT requisition; serial match awaits recovery.",
    versionBSources: ["DOC08", "DOC12", "DOC13"],
  },
];

function DocChip({
  docId,
  validIds,
  onOpenDocId,
  variant = "default",
}: {
  docId: string;
  validIds: Set<string>;
  onOpenDocId: (id: string) => void;
  variant?: "default" | "conflict";
}) {
  return (
    <button
      type="button"
      disabled={!validIds.has(docId)}
      onClick={() => onOpenDocId(docId)}
      className={`inline-flex min-h-[44px] items-center rounded-md border px-2.5 font-mono text-[11.5px] font-semibold transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
        variant === "conflict"
          ? "border-conflict-border bg-surface text-conflict hover:border-conflict hover:bg-conflict-bg"
          : "border-hairline-strong bg-surface text-amber hover:border-amber hover:bg-elevated"
      }`}
    >
      {docId}
    </button>
  );
}

export function SuspectProfileView({
  documents,
  onOpenDocId,
}: SuspectProfileViewProps) {
  const validIds = useMemo(
    () => new Set(documents.map((d) => d.doc_id)),
    [documents]
  );

  const badgeLog = useMemo(() => {
    const doc = documents.find((d) => d.doc_id === "DOC09");
    return parseEmployeeCsv(doc, "EMP-204", "Daniyal Rehan");
  }, [documents]);

  const serverLog = useMemo(() => {
    const doc = documents.find((d) => d.doc_id === "DOC08");
    return parseEmployeeCsv(doc, "EMP-204", "drehan");
  }, [documents]);

  const afterHoursBadges = badgeLog.rows.filter((r) => {
    const ts = r[0] ?? "";
    const timePart = ts.split(" ")[1] ?? "";
    return timePart >= "21:00";
  }).length;

  const dlpAlerts = serverLog.rows.filter((r) =>
    r.some((c) => c.includes("ALERT") || c.includes("USB_WRITE"))
  ).length;

  return (
    <div className="scroll-pane h-full w-full overflow-y-auto bg-transparent px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Profile Header */}
        <section className="glow-card rounded-xl border border-hairline p-5 sm:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-4">
              <div
                aria-hidden="true"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#4338CA] via-[#6D28D9] to-[#0D9488] font-serif text-[22px] font-bold text-white shadow-md"
              >
                DR
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[12px] font-semibold text-amber">
                  EMP-204 · username: drehan · Fictional Person of Interest
                </p>
                <h1 className="mt-1 font-serif text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-[32px]">
                  Daniyal Rehan
                </h1>
                <p className="mt-1 text-[14.5px] text-ink-secondary">
                  Senior Systems Engineer · R&amp;D Firmware Group (PROTO-X9 read access)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <DocChip docId="DOC01" validIds={validIds} onOpenDocId={onOpenDocId} />
              <DocChip docId="DOC02" validIds={validIds} onOpenDocId={onOpenDocId} />
              <DocChip docId="DOC11" validIds={validIds} onOpenDocId={onOpenDocId} />
              <DocChip docId="DOC13" validIds={validIds} onOpenDocId={onOpenDocId} />
            </div>
          </div>

          <div
            role="note"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-abstain-border bg-abstain-bg px-3.5 py-2.5 text-[13px] text-abstain"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Record summary only — not a finding of guilt.</strong>{" "}
              Every entry below is parsed directly from the fictional case file.
              Items absent from the record (car plate number, bank balance,
              phone records, home address) are excluded.
            </span>
          </div>

          {/* 4 Summary Metrics */}
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-hairline bg-elevated/70 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
                <KeyRound className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
                <span>Badge scans (Oct 22)</span>
              </div>
              <p className="mt-1.5 font-mono text-[24px] font-semibold text-ink tabular-nums">
                {badgeLog.rows.length}
              </p>
              <p className="text-[11.5px] text-ink-muted tabular-nums">
                {afterHoursBadges} after 21:00
              </p>
            </div>

            <div className="rounded-lg border border-hairline bg-elevated/70 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
                <Database className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
                <span>Server log events</span>
              </div>
              <p className="mt-1.5 font-mono text-[24px] font-semibold text-ink tabular-nums">
                {serverLog.rows.length}
              </p>
              <p className="text-[11.5px] text-ink-muted tabular-nums">
                {dlpAlerts} DLP USB alert
              </p>
            </div>

            <div className="rounded-lg border border-conflict-border bg-conflict-bg p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-conflict">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Known contradictions</span>
              </div>
              <p className="mt-1.5 font-mono text-[24px] font-semibold text-conflict tabular-nums">
                {KNOWN_CONTRADICTIONS.length}
              </p>
              <p className="text-[11.5px] text-ink-secondary">
                Documents disagree
              </p>
            </div>

            <div className="rounded-lg border border-unverified-border bg-unverified-bg p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-unverified">
                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                <span>P-Card flag (Oct 21)</span>
              </div>
              <p className="mt-1.5 font-mono text-[20px] font-semibold text-unverified tabular-nums">
                TXN-88412
              </p>
              <p className="text-[11.5px] text-ink-secondary">
                64GB USB · PKR 4,850
              </p>
            </div>
          </div>

          {/* Key HR & Statement Facts */}
          <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-hairline pt-4 text-[13.5px] sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <Briefcase
                className="mt-0.5 h-4 w-4 shrink-0 text-amber"
                aria-hidden="true"
              />
              <div>
                <dt className="text-[11.5px] font-medium text-ink-muted">
                  Employment &amp; Notice (DOC11)
                </dt>
                <dd className="text-ink-secondary">
                  Employed since March 2022. Submitted two-week resignation on
                  Oct 9, 2026 for a competing robotics firm; final day Oct 23.
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <UserCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-amber"
                aria-hidden="true"
              />
              <div>
                <dt className="text-[11.5px] font-medium text-ink-muted">
                  Prior Request (DOC05)
                </dt>
                <dd className="text-ink-secondary">
                  Asked manager on Oct 21 if offline NX-V4-Prototype tarballs
                  could be copied for travel review; request was denied.
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Receipt
                className="mt-0.5 h-4 w-4 shrink-0 text-unverified"
                aria-hidden="true"
              />
              <div>
                <dt className="text-[11.5px] font-medium text-ink-muted">
                  Corporate Expense Note (DOC13)
                </dt>
                <dd className="text-ink-secondary">
                  Purchased SanDisk Ultra 64GB USB (VID_0781_PID_5591 series) on
                  Oct 21 with no IT requisition; serial recovery pending.
                </dd>
              </div>
            </div>
          </dl>
        </section>

        {/* Section 1: Badge Entries (parsed live from DOC09) */}
        <section className="glow-card overflow-hidden rounded-xl border border-hairline">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3.5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber" aria-hidden="true" />
              <h2 className="font-serif text-[19px] font-semibold text-ink">
                Badge Entries — EMP-204
              </h2>
            </div>
            <DocChip docId="DOC09" validIds={validIds} onOpenDocId={onOpenDocId} />
          </div>

          <div className="scroll-pane w-full overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left font-mono text-[12px] tabular-nums">
              <thead>
                <tr className="border-b border-hairline bg-elevated text-ink-muted">
                  {badgeLog.headers.map((h) => (
                    <th key={h} className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/80">
                {badgeLog.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, badgeLog.headers.length)}
                      className="px-4 py-6 text-center font-sans text-[13.5px] text-ink-muted"
                    >
                      No badge records found for EMP-204 in DOC09.
                    </td>
                  </tr>
                ) : (
                  badgeLog.rows.map((cols, idx) => {
                    const timePart = (cols[0] ?? "").split(" ")[1] ?? "";
                    const isLate = timePart >= "21:00";
                    return (
                      <tr
                        key={idx}
                        className={
                          isLate
                            ? "bg-conflict-bg/80 text-ink"
                            : "text-ink-secondary hover:bg-elevated/50"
                        }
                      >
                        {cols.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`px-4 py-2.5 whitespace-nowrap ${
                              isLate && (cIdx === 0 || cIdx === 5)
                                ? "font-semibold text-conflict"
                                : ""
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="border-t border-hairline bg-elevated/40 px-5 py-2.5 text-[12px] text-ink-muted">
            Purple-highlighted rows indicate after-21:00 entries/exits that
            conflict with statements in DOC02 and DOC03.
          </p>
        </section>

        {/* Section 2: Server Logins & Actions (parsed live from DOC08) */}
        <section className="glow-card overflow-hidden rounded-xl border border-hairline">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-amber" aria-hidden="true" />
              <h2 className="font-serif text-[19px] font-semibold text-ink">
                Server Logins &amp; Actions — drehan
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <DocChip docId="DOC08" validIds={validIds} onOpenDocId={onOpenDocId} />
              <DocChip docId="DOC12" validIds={validIds} onOpenDocId={onOpenDocId} />
            </div>
          </div>

          <div className="scroll-pane w-full overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left font-mono text-[12px] tabular-nums">
              <thead>
                <tr className="border-b border-hairline bg-elevated text-ink-muted">
                  {serverLog.headers.map((h) => (
                    <th key={h} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/80">
                {serverLog.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, serverLog.headers.length)}
                      className="px-4 py-6 text-center font-sans text-[13.5px] text-ink-muted"
                    >
                      No server events found for drehan in DOC08.
                    </td>
                  </tr>
                ) : (
                  serverLog.rows.map((cols, idx) => {
                    const isAlert = cols.some(
                      (c) => c.includes("ALERT") || c.includes("USB_WRITE")
                    );
                    const timePart = (cols[0] ?? "").split(" ")[1] ?? "";
                    const isLate = timePart >= "21:00";
                    return (
                      <tr
                        key={idx}
                        className={
                          isAlert
                            ? "bg-unverified-bg text-ink"
                            : isLate
                              ? "bg-elevated/60 text-ink"
                              : "text-ink-secondary hover:bg-elevated/40"
                        }
                      >
                        {cols.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`px-3.5 py-2.5 whitespace-nowrap ${
                              isAlert && (cIdx === 5 || cIdx === 8)
                                ? "font-bold text-unverified"
                                : ""
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="border-t border-hairline bg-elevated/40 px-5 py-2.5 text-[12px] text-ink-muted">
            Orange-highlighted row marks the DLP USB mass-storage write alert
            on LAB-WS-14 (4.82 GB archive NX-V4-Prototype.tar.gz).
          </p>
        </section>

        {/* Section 3: Known Contradictions */}
        <section className="space-y-3.5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-conflict" aria-hidden="true" />
            <h2 className="font-serif text-[22px] font-semibold text-ink">
              Known Contradictions ({KNOWN_CONTRADICTIONS.length})
            </h2>
          </div>

          <div className="space-y-4">
            {KNOWN_CONTRADICTIONS.map((item, idx) => (
              <article
                key={idx}
                className="rounded-xl border border-conflict-border bg-conflict-bg p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <h3 className="text-[15.5px] font-semibold text-ink">
                    {idx + 1}. {item.topic}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded border border-conflict-border bg-surface px-2.5 py-0.5 text-[11.5px] font-semibold text-conflict">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Documents disagree
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {/* Version A */}
                  <div className="flex flex-col justify-between rounded-lg border border-conflict-border bg-surface p-3.5 shadow-sm">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-conflict">
                          Version A · {item.versionALabel}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {item.versionASources.map((src) => (
                            <DocChip
                              key={src}
                              docId={src}
                              validIds={validIds}
                              onOpenDocId={onOpenDocId}
                              variant="conflict"
                            />
                          ))}
                        </div>
                      </div>
                      <p className="mt-2 font-mono text-[12px] leading-relaxed text-ink-secondary">
                        {item.versionAText}
                      </p>
                    </div>
                  </div>

                  {/* Version B */}
                  <div className="flex flex-col justify-between rounded-lg border border-conflict-border bg-surface p-3.5 shadow-sm">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-conflict">
                          Version B · {item.versionBLabel}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {item.versionBSources.map((src) => (
                            <DocChip
                              key={src}
                              docId={src}
                              validIds={validIds}
                              onOpenDocId={onOpenDocId}
                              variant="conflict"
                            />
                          ))}
                        </div>
                      </div>
                      <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
                        {item.versionBText}
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
