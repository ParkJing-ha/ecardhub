import { createElement } from "react";
import {
  Cake,
  GraduationCap,
  Heart,
  HeartHandshake,
  PartyPopper,
  Plane,
  Sparkles,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type { EventCategory } from "./types";

export function categorySurface(cat: EventCategory) {
  const map: Record<EventCategory, string> = {
    Wedding: "#f6edf1",
    Graduation: "#edf2fa",
    Birthday: "#faf1df",
    "Kitchen Party": "#f3eef8",
    Holiday: "#eaf4ee",
    Anniversary: "#f7edf0",
    "Send-off": "#edf2f8",
    "Custom Ceremony": "#f2f0e8",
  };
  return map[cat] || "#f1f5f9";
}

const categoryIcons: Record<EventCategory, LucideIcon> = {
  Wedding: HeartHandshake,
  Graduation: GraduationCap,
  Birthday: Cake,
  "Kitchen Party": Utensils,
  Holiday: PartyPopper,
  Anniversary: Heart,
  "Send-off": Plane,
  "Custom Ceremony": Sparkles,
};

export function CategoryIcon({ category, size = 20 }: { category: EventCategory; size?: number }) {
  return createElement(categoryIcons[category] ?? Sparkles, {
    size,
    strokeWidth: 1.8,
    "aria-hidden": true,
  });
}

export function categoryIconTone(cat: EventCategory) {
  const map: Record<EventCategory, string> = {
    Wedding: "#8a5269",
    Graduation: "#5272a5",
    Birthday: "#946b1e",
    "Kitchen Party": "#70579b",
    Holiday: "#337451",
    Anniversary: "#915567",
    "Send-off": "#4d709e",
    "Custom Ceremony": "#806b32",
  };
  return map[cat] || "#64748b";
}
