"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Template } from "@/lib/templates.ts";
import TemplateDecoration from "./TemplateDecoration";
import { useAppPreferences } from "@/components/AppPreferencesProvider";

interface TemplateCardProps {
  template: Template;
  selected?: boolean;
  onSelect: (template: Template) => void;
}

export default function TemplateCard({
  template,
  selected,
  onSelect,
}: TemplateCardProps) {
  const { language } = useAppPreferences();
  const split = template.layout === "split";
  const sansFont = /inter|arial|helvetica|roboto|outfit|sans/i.test(template.font_family);
  const fontFamily = `${template.font_family}, ${sansFont ? "Arial, sans-serif" : "Georgia, serif"}`;
  return (
    <button
      type="button"
      aria-pressed={Boolean(selected)}
      onClick={() => onSelect(template)}
      className={cn(
        "text-left rounded-xl border p-3 transition hover:shadow-md",
        selected ? "border-primary ring-2 ring-primary/30" : "border-border",
      )}
    >
      <div
        className="aspect-[3/4] rounded-lg overflow-hidden mb-2 relative"
        style={{
          background: template.image_data_url
            ? `${template.background_color} url(${template.image_data_url}) center / cover no-repeat`
            : template.background_color,
          color: template.text_color,
          fontFamily,
          containerType: "inline-size",
        }}
      >
        {template.image_data_url && <div className="absolute inset-0 bg-white/60" />}
        {!template.image_data_url && <TemplateDecoration layout={template.layout} primary={template.primary_color} accent={template.accent_color} />}
        <div className={`absolute inset-x-[13%] top-[19%] bottom-[14%] flex flex-col ${split ? "items-start text-left" : "items-center text-center"}`}>
          <div
            className="mb-[10%] h-px w-[20%]"
            style={{ background: template.primary_color }}
          />
          <p
            className="text-[5cqw] uppercase tracking-widest"
            style={{ color: template.primary_color }}
          >
            {template.category}
          </p>
          <p
            className="mt-[10%] break-words text-[11cqw] font-semibold leading-tight"
            style={{ color: template.primary_color }}
          >
            {template.name}
          </p>
          <p className="mt-[12%] text-[5.5cqw] leading-relaxed">Together, let&apos;s celebrate.</p>
          <div className="mt-auto h-px w-[35%]" style={{ background: template.accent_color }} />
          <p className="mt-[9%] text-[4cqw] uppercase tracking-[0.2em]">You are invited</p>
        </div>
        {selected && (
          <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
            <Check className="w-3 h-3" />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{template.name}</p>
          <p className="text-xs text-muted-foreground">
            {template.style} · {template.layout}
          </p>
        </div>
        <span className="text-[0.6rem] shrink-0 rounded-full bg-secondary px-2 py-0.5">
          {template.is_premium ? "Premium" : language === "sw" ? "Bure" : "Free"}
        </span>
      </div>
    </button>
  );
}
