// Template data model + presets for the invitation card builder.
// Pure data — safe to import from both server and client components.

export type TemplateCategory =
  | "Wedding"
  | "Graduation"
  | "Birthday"
  | "Kitchen Party"
  | "Holiday"
  | "Anniversary"
  | "Send-off"
  | "Custom Ceremony"
  | "All";

export type TemplateStyle =
  | "Elegant"
  | "Modern"
  | "Floral"
  | "Minimal"
  | "Classic"
  | "Bold"
  | "Custom";

export type TemplateLayout =
  | "centered"
  | "split"
  | "frame"
  | "minimal"
  | "botanical"
  | "arch"
  | "confetti"
  | "geometric"
  | "ornate";

export interface Template {
  id: string;
  event?: string | number | null;
  name: string;
  category: TemplateCategory;
  style: TemplateStyle;
  primary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  font_family: string;
  layout: TemplateLayout;
  thumbnail?: string;
  image_data_url?: string;
  is_premium: boolean;
  is_custom: boolean;
  description?: string;
}

export const EVENT_CATEGORIES: TemplateCategory[] = [
  "Wedding",
  "Graduation",
  "Birthday",
  "Kitchen Party",
  "Holiday",
  "Anniversary",
  "Send-off",
  "Custom Ceremony",
];

export const FONTS = ["Playfair Display", "Cormorant Garamond", "Inter"];
export const LAYOUTS: TemplateLayout[] = [
  "centered",
  "split",
  "frame",
  "minimal",
  "botanical",
  "arch",
  "confetti",
  "geometric",
  "ornate",
];

// Preset IDs use their array index. Keep existing entries in place and append
// new designs so saved references continue to resolve to the same template.
export const PRESET_TEMPLATES: Omit<Template, "id" | "is_custom">[] = [
  {
    name: "Royal Bloom",
    category: "Wedding",
    style: "Elegant",
    primary_color: "#7A2E45",
    accent_color: "#C9A24B",
    background_color: "#FBF7F0",
    text_color: "#2A1A2E",
    font_family: "Playfair Display",
    layout: "centered",
    is_premium: false,
  },
  {
    name: "Gilded Frame",
    category: "Wedding",
    style: "Classic",
    primary_color: "#3E2C1D",
    accent_color: "#C9A24B",
    background_color: "#1E1612",
    text_color: "#F5EBD7",
    font_family: "Cormorant Garamond",
    layout: "frame",
    is_premium: true,
  },
  {
    name: "Garden Party",
    category: "Birthday",
    style: "Floral",
    primary_color: "#2F6B4F",
    accent_color: "#E8A33D",
    background_color: "#F2F7EE",
    text_color: "#1F3A2A",
    font_family: "Playfair Display",
    layout: "split",
    is_premium: false,
  },
  {
    name: "Midnight Gala",
    category: "Anniversary",
    style: "Modern",
    primary_color: "#1B2A4A",
    accent_color: "#D4AF37",
    background_color: "#0F1726",
    text_color: "#E8EEF7",
    font_family: "Inter",
    layout: "minimal",
    is_premium: true,
  },
  {
    name: "Soft Petal",
    category: "Kitchen Party",
    style: "Floral",
    primary_color: "#B5456B",
    accent_color: "#F2C9A0",
    background_color: "#FDF2F4",
    text_color: "#4A2230",
    font_family: "Cormorant Garamond",
    layout: "centered",
    is_premium: false,
  },
  {
    name: "Cap & Gown",
    category: "Graduation",
    style: "Classic",
    primary_color: "#1F3A5F",
    accent_color: "#C9A24B",
    background_color: "#F4F6FB",
    text_color: "#16223A",
    font_family: "Playfair Display",
    layout: "split",
    is_premium: false,
  },
  {
    name: "Tropic Sun",
    category: "Holiday",
    style: "Bold",
    primary_color: "#C2410C",
    accent_color: "#FACC15",
    background_color: "#FFF7E6",
    text_color: "#3A1A0A",
    font_family: "Inter",
    layout: "centered",
    is_premium: false,
  },
  {
    name: "Bon Voyage",
    category: "Send-off",
    style: "Minimal",
    primary_color: "#334155",
    accent_color: "#38BDF8",
    background_color: "#F8FAFC",
    text_color: "#0F172A",
    font_family: "Inter",
    layout: "minimal",
    is_premium: false,
  },
  {
    name: "Ivory Script",
    category: "Custom Ceremony",
    style: "Elegant",
    primary_color: "#5B3A29",
    accent_color: "#B08D57",
    background_color: "#FBF6EE",
    text_color: "#3A2A1F",
    font_family: "Cormorant Garamond",
    layout: "centered",
    is_premium: false,
  },
  {
    name: "Olive Vows",
    category: "Wedding",
    style: "Floral",
    primary_color: "#365444",
    accent_color: "#7D936A",
    background_color: "#F7F8F0",
    text_color: "#283B30",
    font_family: "Cormorant Garamond",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Ivory Arch",
    category: "Wedding",
    style: "Minimal",
    primary_color: "#634B3C",
    accent_color: "#AD805F",
    background_color: "#FFFAF3",
    text_color: "#45372F",
    font_family: "Playfair Display",
    layout: "arch",
    is_premium: false,
  },
  {
    name: "Midnight Geometry",
    category: "Wedding",
    style: "Modern",
    primary_color: "#F3E5C5",
    accent_color: "#C5A264",
    background_color: "#17283A",
    text_color: "#E6EBEF",
    font_family: "Inter",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Laurels of Success",
    category: "Graduation",
    style: "Elegant",
    primary_color: "#204E42",
    accent_color: "#A88945",
    background_color: "#F8F6ED",
    text_color: "#263D35",
    font_family: "Cormorant Garamond",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Future Forward",
    category: "Graduation",
    style: "Modern",
    primary_color: "#1D3F77",
    accent_color: "#E0A42F",
    background_color: "#F1F5FC",
    text_color: "#253750",
    font_family: "Inter",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Honor Roll",
    category: "Graduation",
    style: "Classic",
    primary_color: "#F4DCA0",
    accent_color: "#C9AA5E",
    background_color: "#182B45",
    text_color: "#EDF0F5",
    font_family: "Playfair Display",
    layout: "ornate",
    is_premium: false,
  },
  {
    name: "Bright Beginnings",
    category: "Graduation",
    style: "Bold",
    primary_color: "#284E9A",
    accent_color: "#BD861B",
    background_color: "#FFF9E8",
    text_color: "#26364D",
    font_family: "Inter",
    layout: "confetti",
    is_premium: false,
  },
  {
    name: "Confetti Pop",
    category: "Birthday",
    style: "Bold",
    primary_color: "#A32B67",
    accent_color: "#008478",
    background_color: "#FFF2F8",
    text_color: "#54213A",
    font_family: "Inter",
    layout: "confetti",
    is_premium: false,
  },
  {
    name: "Cosmic Birthday",
    category: "Birthday",
    style: "Modern",
    primary_color: "#EAD8FF",
    accent_color: "#B9A1EE",
    background_color: "#292040",
    text_color: "#F2EAFB",
    font_family: "Inter",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Golden Birthday",
    category: "Birthday",
    style: "Elegant",
    primary_color: "#755124",
    accent_color: "#B68941",
    background_color: "#FFF8E9",
    text_color: "#4F3C28",
    font_family: "Playfair Display",
    layout: "arch",
    is_premium: false,
  },
  {
    name: "Simple Wishes",
    category: "Birthday",
    style: "Minimal",
    primary_color: "#934B3E",
    accent_color: "#B97766",
    background_color: "#FFF4ED",
    text_color: "#593D36",
    font_family: "Inter",
    layout: "minimal",
    is_premium: false,
  },
  {
    name: "Sage Gathering",
    category: "Kitchen Party",
    style: "Floral",
    primary_color: "#3C5947",
    accent_color: "#8A9B71",
    background_color: "#F5F7EF",
    text_color: "#314437",
    font_family: "Cormorant Garamond",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Terracotta Arch",
    category: "Kitchen Party",
    style: "Modern",
    primary_color: "#934A35",
    accent_color: "#B56D50",
    background_color: "#FBEEE5",
    text_color: "#603E32",
    font_family: "Inter",
    layout: "arch",
    is_premium: false,
  },
  {
    name: "Heritage Rose",
    category: "Kitchen Party",
    style: "Classic",
    primary_color: "#733650",
    accent_color: "#B07C6D",
    background_color: "#FCF2EF",
    text_color: "#523342",
    font_family: "Playfair Display",
    layout: "ornate",
    is_premium: false,
  },
  {
    name: "Chic Soiree",
    category: "Kitchen Party",
    style: "Minimal",
    primary_color: "#3C3A36",
    accent_color: "#8B7964",
    background_color: "#FAF8F2",
    text_color: "#49453F",
    font_family: "Inter",
    layout: "minimal",
    is_premium: false,
  },
  {
    name: "Palm Retreat",
    category: "Holiday",
    style: "Floral",
    primary_color: "#23664D",
    accent_color: "#689C69",
    background_color: "#EFF8EB",
    text_color: "#2B4D39",
    font_family: "Cormorant Garamond",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Coastal Escape",
    category: "Holiday",
    style: "Minimal",
    primary_color: "#216477",
    accent_color: "#BA8550",
    background_color: "#F1F9FA",
    text_color: "#2C4B53",
    font_family: "Inter",
    layout: "split",
    is_premium: false,
  },
  {
    name: "Starlit Holiday",
    category: "Holiday",
    style: "Elegant",
    primary_color: "#E3EAF5",
    accent_color: "#A5C3DF",
    background_color: "#172B42",
    text_color: "#E5EDF4",
    font_family: "Playfair Display",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Festive Cheer",
    category: "Holiday",
    style: "Classic",
    primary_color: "#8C3040",
    accent_color: "#3C7A58",
    background_color: "#FFFAEF",
    text_color: "#4B3935",
    font_family: "Playfair Display",
    layout: "confetti",
    is_premium: false,
  },
  {
    name: "Timeless Gold",
    category: "Anniversary",
    style: "Classic",
    primary_color: "#795329",
    accent_color: "#AD8544",
    background_color: "#FCF7EB",
    text_color: "#54412C",
    font_family: "Cormorant Garamond",
    layout: "ornate",
    is_premium: false,
  },
  {
    name: "Rose Remembrance",
    category: "Anniversary",
    style: "Floral",
    primary_color: "#8A405B",
    accent_color: "#A57780",
    background_color: "#FDF2F3",
    text_color: "#573440",
    font_family: "Playfair Display",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Silver Milestone",
    category: "Anniversary",
    style: "Minimal",
    primary_color: "#47566B",
    accent_color: "#8594A7",
    background_color: "#F4F6FA",
    text_color: "#394657",
    font_family: "Inter",
    layout: "arch",
    is_premium: false,
  },
  {
    name: "Ruby Jubilee",
    category: "Anniversary",
    style: "Bold",
    primary_color: "#FFE3D3",
    accent_color: "#D6B171",
    background_color: "#672B3F",
    text_color: "#FFF0E8",
    font_family: "Playfair Display",
    layout: "confetti",
    is_premium: false,
  },
  {
    name: "New Chapter",
    category: "Send-off",
    style: "Elegant",
    primary_color: "#92503F",
    accent_color: "#BA896A",
    background_color: "#FCF0E6",
    text_color: "#5F4035",
    font_family: "Cormorant Garamond",
    layout: "arch",
    is_premium: false,
  },
  {
    name: "Olive Farewell",
    category: "Send-off",
    style: "Floral",
    primary_color: "#4E5F3A",
    accent_color: "#879563",
    background_color: "#F6F7ED",
    text_color: "#3D4930",
    font_family: "Playfair Display",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Royal Send-off",
    category: "Send-off",
    style: "Classic",
    primary_color: "#F3D8B6",
    accent_color: "#C29B6D",
    background_color: "#3E2C42",
    text_color: "#F5EAF1",
    font_family: "Cormorant Garamond",
    layout: "ornate",
    is_premium: false,
  },
  {
    name: "Sunset Celebration",
    category: "Send-off",
    style: "Bold",
    primary_color: "#A24928",
    accent_color: "#C78135",
    background_color: "#FFF3DF",
    text_color: "#633E2A",
    font_family: "Inter",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Heritage Ceremony",
    category: "Custom Ceremony",
    style: "Classic",
    primary_color: "#71502F",
    accent_color: "#9F7846",
    background_color: "#F9F2E6",
    text_color: "#503E2A",
    font_family: "Playfair Display",
    layout: "ornate",
    is_premium: false,
  },
  {
    name: "Urban Canvas",
    category: "Custom Ceremony",
    style: "Modern",
    primary_color: "#29394C",
    accent_color: "#C3683C",
    background_color: "#F7F8FA",
    text_color: "#364150",
    font_family: "Inter",
    layout: "geometric",
    is_premium: false,
  },
  {
    name: "Botanical Grace",
    category: "Custom Ceremony",
    style: "Floral",
    primary_color: "#28675B",
    accent_color: "#799878",
    background_color: "#EFF7F2",
    text_color: "#304E44",
    font_family: "Cormorant Garamond",
    layout: "botanical",
    is_premium: false,
  },
  {
    name: "Pure Simplicity",
    category: "Custom Ceremony",
    style: "Minimal",
    primary_color: "#3F4750",
    accent_color: "#8B9398",
    background_color: "#F7F8F7",
    text_color: "#414950",
    font_family: "Inter",
    layout: "arch",
    is_premium: false,
  },
];

/** Merge DB-stored templates with the built-in presets. */
export function allTemplates(dbTemplates: Template[] = []): Template[] {
  const presets: Template[] = PRESET_TEMPLATES.map((t, i) => ({
    ...t,
    id: `preset-${i}`,
    is_custom: false,
  }));

  const signature = (template: Template) => JSON.stringify([
    template.category,
    template.name.trim().toLowerCase(),
    template.style,
    template.primary_color.toLowerCase(),
    template.accent_color.toLowerCase(),
    template.background_color.toLowerCase(),
    template.text_color.toLowerCase(),
    template.font_family.toLowerCase(),
    template.layout,
    template.image_data_url || "",
  ]);
  // Keep the first persisted copy and its ID, and omit only visually identical
  // preset copies (such as a DB-backed Olive Vows alongside preset Olive Vows).
  // This is a display merge; no stored template or card reference is deleted.
  const seen = new Set<string>();
  const uniqueDatabaseTemplates = dbTemplates.filter((template) => {
    const key = signature(template);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [
    ...uniqueDatabaseTemplates,
    ...presets.filter((template) => !seen.has(signature(template))),
  ];
}

export interface PackageOption {
  id: string;
  name: string;
  desc: string;
}

export const PACKAGES: PackageOption[] = [
  { id: "sms", name: "SMS", desc: "Normal SMS with the event text details only." },
  { id: "sms_whatsapp", name: "SMS + WhatsApp", desc: "Card and event information on WhatsApp, plus event text details by SMS." },
  { id: "whatsapp", name: "WhatsApp only", desc: "Invitation card, template, and event information on WhatsApp." },
  { id: "email", name: "Email", desc: "Invitation delivered by email only." },
  { id: "sms_whatsapp_email", name: "SMS + WhatsApp + Email", desc: "All channels: WhatsApp card, SMS event details, and email invitation." },
];

export function generateCode(prefix = "INV"): string {
  const a = Math.random().toString(36).slice(2, 7).toUpperCase();
  const b = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${a}${b}`;
}
