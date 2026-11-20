import type { TemplateLayout } from "@/lib/templates";

/** Edge decorations shared by catalogue thumbnails and the live card preview. */
export default function TemplateDecoration({ layout, primary, accent }: {
  layout: TemplateLayout;
  primary: string;
  accent: string;
}) {
  const leaves = [[26, 174, -20], [43, 149, 38], [36, 110, -20], [60, 85, 45], [83, 47, 65], [121, 30, 70]];
  const confetti = [[26, 74], [560, 90], [35, 215], [570, 245], [30, 380], [565, 420], [28, 524], [570, 550], [30, 714], [560, 724], [120, 770], [480, 774], [235, 28], [405, 24]];

  return (
    <svg aria-hidden="true" focusable="false" data-template-layout={layout} viewBox="0 0 600 800" className="pointer-events-none absolute inset-0 h-full w-full" fill="none">
      {layout === "frame" && <>
        <rect x="38" y="38" width="524" height="724" rx="12" stroke={accent} strokeWidth="2" />
        <rect x="46" y="46" width="508" height="708" rx="8" stroke={accent} />
      </>}
      {layout === "split" && <rect x="574" width="26" height="800" fill={primary} />}
      {layout === "botanical" && [false, true].map((flipped) => <g key={String(flipped)} transform={flipped ? "translate(600 800) rotate(180)" : undefined}>
        <path d="M20 210Q28 72 164 22" stroke={primary} strokeWidth="2" opacity="0.6" />
        {leaves.map(([x, y, angle]) => <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="9" ry="22" transform={`rotate(${angle} ${x} ${y})`} fill={accent} opacity="0.55" />)}
        <circle cx="35" cy="45" r="8" fill={primary} opacity="0.25" />
      </g>)}
      {layout === "arch" && <>
        <path d="M34 754V130Q34 30 134 30H466Q566 30 566 130V754Z" stroke={accent} strokeWidth="2" />
        <path d="M46 742V134Q46 42 138 42H462Q554 42 554 134V742Z" stroke={accent} opacity="0.5" />
        <path d="M260 766H340" stroke={primary} strokeWidth="2" />
      </>}
      {layout === "confetti" && <>
        {confetti.map(([x, y], index) => <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${index * 29})`} opacity="0.65">
          {index % 3 === 0 ? <circle r="5" fill={accent} />
            : index % 3 === 1 ? <path d="M-5-5L5 5M-5 5L5-5" stroke={primary} strokeWidth="3" />
              : <path d="M0-7L6 5H-6Z" fill={accent} />}
        </g>)}
        <path d="M14 94Q48 112 20 132M580 640Q550 658 584 676" stroke={primary} strokeWidth="3" opacity="0.5" />
      </>}
      {layout === "geometric" && <>
        <path d="M0 0H195L0 195Z" fill={accent} opacity="0.14" />
        <path d="M600 800H405L600 605Z" fill={accent} opacity="0.14" />
        <path d="M0 155L155 0M445 800L600 645" stroke={accent} strokeWidth="2" opacity="0.65" />
        <path d="M0 175L175 0M425 800L600 625" stroke={primary} opacity="0.5" />
        <circle cx="560" cy="42" r="13" stroke={accent} />
        <circle cx="40" cy="758" r="13" stroke={accent} />
      </>}
      {layout === "ornate" && <>
        <rect x="30" y="30" width="540" height="740" stroke={accent} strokeWidth="2" />
        <rect x="40" y="40" width="520" height="720" stroke={accent} />
        {["40 40", "560 40", "40 760", "560 760"].map((point) => <path key={point} d="M0-10L10 0 0 10-10 0Z" transform={`translate(${point})`} fill={accent} />)}
        <path d="M245 50H280L300 62 320 50H355M245 750H280L300 738 320 750H355" stroke={accent} strokeWidth="2" />
      </>}
    </svg>
  );
}
