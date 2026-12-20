import { useMemo, useState } from "react";
import {
  Briefcase,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  FileText,
  KeyRound,
  Mail,
  MessageSquare,
  Receipt,
  Search,
  Shield,
  Tag,
  User,
  Video,
  X,
} from "lucide-react";
import type { CaseDocument } from "../types";

export const ENTITY_GROUPS: Array<{
  label: string;
  kind: "person" | "device" | "ticket";
  items: string[];
}> = [
  {
    label: "People",
    kind: "person",
    items: [
      "Daniyal Rehan",
      "Sana Tariq",
      "Ayesha Mahmood",
      "Farhan Siddiqui",
    ],
  },
  {
    label: "Devices",
    kind: "device",
    items: ["LAB-WS-14", "USB_VID_0781_PID_5591"],
  },
  {
    label: "Tickets",
    kind: "ticket",
    items: ["JIRA-8821"],
  },
];

interface DocumentListPanelProps {
  caseId: string;
  caseTitle: string;
  documents: CaseDocument[];
  totalChunks: number;
  citedDocCounts: Map<string, number>;
  activeDocId: string | null;
  selectedEntity: string | null;
  onSelectEntity: (entity: string | null) => void;
  loading?: boolean;
  onSelectDocument: (doc: CaseDocument) => void;
}

function getDocumentIcon(type: string) {
  const lower = type.toLowerCase();
  if (lower.includes("email")) return Mail;
  if (lower.includes("chat")) return MessageSquare;
  if (lower.includes("server access log")) return Database;
  if (lower.includes("badge")) return KeyRound;
  if (lower.includes("cctv")) return Video;
  if (lower.includes("hr memo")) return Briefcase;
  if (lower.includes("it security")) return Shield;
  if (lower.includes("expense") || lower.includes("transaction")) return Receipt;
  if (lower.includes("ticket")) return CheckSquare;
  if (lower.includes("witness")) return MessageSquare;
  return FileText;
}

function docMentionsTerm(doc: CaseDocument, termLower: string): boolean {
  if (
    doc.title.toLowerCase().includes(termLower) ||
    doc.summary.toLowerCase().includes(termLower) ||
    doc.author.toLowerCase().includes(termLower)
  ) {
    return true;
  }
  return doc.chunks.some((ch) => ch.text.toLowerCase().includes(termLower));
}

export function DocumentListPanel({
  caseId,
  caseTitle,
  documents,
  totalChunks,
  citedDocCounts,
  activeDocId,
  selectedEntity,
  onSelectEntity,
  loading = false,
  onSelectDocument,
}: DocumentListPanelProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [showEntities, setShowEntities] = useState(true);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const entityLower = selectedEntity?.trim().toLowerCase() ?? "";

    return documents.filter((doc) => {
      if (entityLower && !docMentionsTerm(doc, entityLower)) {
        return false;
      }
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.type.toLowerCase().includes(q) ||
        doc.exhibit_ref.toLowerCase().includes(q) ||
        doc.author.toLowerCase().includes(q) ||
        doc.doc_id.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q)
      );
    });
  }, [documents, searchTerm, selectedEntity]);

  const hasFilter = Boolean(searchTerm.trim() || selectedEntity);

  return (
    <aside
      aria-label="Case documents"
      className="glow-surface flex h-full min-h-0 flex-col"
    >
      <div className="border-b border-hairline px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-[17px] font-semibold tracking-tight text-ink">
            Case Documents
          </h2>
          <span
            aria-live="polite"
            className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap shrink-0"
          >
            {hasFilter
              ? `${filtered.length} of ${documents.length} files`
              : `${documents.length} files · ${totalChunks} chunks`}
          </span>
        </div>
        <p className="mt-1 truncate text-[12px] text-ink-muted">
          {caseId} · {caseTitle}
        </p>

        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            role="searchbox"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchTerm) {
                e.preventDefault();
                setSearchTerm("");
              }
            }}
            placeholder="Filter by title or type..."
            aria-label="Filter case documents by title or type"
            className="min-h-[44px] w-full rounded-md border border-hairline bg-canvas pl-9 pr-11 text-[13.5px] text-ink placeholder:text-ink-muted focus:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/30"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Clear filter"
              className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/40"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* People & Items Entity Filter */}
        <div className="mt-3 border-t border-hairline/70 pt-2.5">
          <button
            type="button"
            aria-expanded={showEntities}
            onClick={() => setShowEntities((prev) => !prev)}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded px-1 text-left text-[12px] font-semibold text-ink-secondary hover:text-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <span className="flex items-center gap-1.5">
              <span>People &amp; Items</span>
              {selectedEntity && (
                <span className="rounded bg-amber/12 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-amber">
                  1 active
                </span>
              )}
            </span>
            {showEntities ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showEntities && (
            <div className="mt-1 space-y-2 pb-1">
              {ENTITY_GROUPS.map((group) => {
                const GroupIcon =
                  group.kind === "person"
                    ? User
                    : group.kind === "device"
                      ? Cpu
                      : Tag;
                return (
                  <div key={group.label}>
                    <p className="mb-1 flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-ink-muted">
                      <GroupIcon className="h-3 w-3" aria-hidden="true" />
                      {group.label}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.items.map((item) => {
                        const active = selectedEntity === item;
                        return (
                          <button
                            key={item}
                            type="button"
                            aria-pressed={active}
                            aria-label={`Filter documents mentioning ${item}`}
                            onClick={() =>
                              onSelectEntity(active ? null : item)
                            }
                            className={`inline-flex min-h-[44px] items-center rounded-md border px-2.5 text-[11.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                              group.kind !== "person" ? "font-mono text-[10.5px]" : ""
                            } ${
                              active
                                ? "border-amber bg-amber text-white"
                                : "border-hairline bg-canvas text-ink-secondary hover:border-amber/60 hover:bg-elevated hover:text-ink"
                            }`}
                          >
                            {item}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="scroll-pane flex-1 overflow-y-auto divide-y divide-hairline/70">
        {loading ? (
          <div className="space-y-3 p-4" aria-label="Loading case documents">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="animate-pulse space-y-2 rounded-md border border-hairline/70 bg-elevated/40 p-3"
              >
                <div className="h-3 w-24 rounded bg-hairline" />
                <div className="h-4 w-4/5 rounded bg-hairline" />
                <div className="h-3 w-full rounded bg-hairline/60" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-[14px] text-ink-secondary">
              No exhibits match the current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                onSelectEntity(null);
              }}
              className="mt-3 min-h-[44px] rounded-md border border-hairline px-4 text-[13px] font-medium text-amber hover:border-amber hover:bg-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              Clear filters
            </button>
          </div>
        ) : (
          filtered.map((doc) => {
            const Icon = getDocumentIcon(doc.type);
            const citedCount = citedDocCounts.get(doc.doc_id) ?? 0;
            const isActive = activeDocId === doc.doc_id;
            return (
              <button
                key={doc.doc_id}
                type="button"
                onClick={() => onSelectDocument(doc)}
                className={`group flex min-h-[44px] w-full flex-col gap-1.5 px-4 py-3.5 text-left transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber ${
                  isActive ? "bg-elevated" : "hover:bg-elevated/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-ink-muted tabular-nums">
                    {doc.doc_id} · {doc.exhibit_ref}
                  </span>
                  {citedCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-amber tabular-nums whitespace-nowrap shrink-0">
                      {citedCount} cited
                    </span>
                  )}
                </div>

                <div className="flex items-start gap-2.5">
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      citedCount > 0
                        ? "text-amber"
                        : "text-ink-muted group-hover:text-amber"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[14px] font-medium leading-snug text-ink group-hover:text-amber">
                    {doc.title}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-1.5 pl-6 text-[11.5px] text-ink-muted tabular-nums">
                  <span>{doc.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{doc.date}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {doc.chunk_count}{" "}
                    {doc.chunk_count === 1 ? "chunk" : "chunks"}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
