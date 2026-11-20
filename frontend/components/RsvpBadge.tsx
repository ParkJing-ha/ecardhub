const MAP: Record<string, { tone: string; label: string }> = {
  accepted: { tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", label: "Accepted" },
  declined: { tone: "bg-rose-500/15 text-rose-700 dark:text-rose-300", label: "Declined" },
  pending: { tone: "bg-muted text-foreground", label: "Pending" },
};

export default function RsvpBadge({ status }: { status: string }) {
  const cfg = MAP[status] || MAP.pending;
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[0.65rem] font-semibold ${cfg.tone}`}
    >
      {cfg.label}
    </span>
  );
}
