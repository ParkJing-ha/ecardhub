import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Hourglass,
  MapPin,
  Palette,
  Phone,
  Plus,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ApiEvent, Event, EventCategory, EventType } from "../types";
import type { Event as InvitationEvent } from "@/lib/data";
import { useAppPreferences } from "../../AppPreferencesProvider";
import { useIsMobile } from "../hooks";
import { SectionHeader } from "../ui";
import { CategoryIcon, categoryIconTone, categorySurface } from "../category";
import { EVENT_CATEGORIES, allTemplates, type Template } from "@/lib/templates";
import { createCustomTemplate, getTemplates } from "@/lib/data";
import TemplateCard from "@/components/templates/TemplateCard";
import InvitationCardPreview from "@/components/templates/InvitationCardPreview";
import { useLoader } from "@/components/LoaderProvider";
import styles from "./CreateEventView.module.css";

const categoryToEventType: Record<EventCategory, EventType> = {
  Wedding: "wedding",
  Graduation: "graduation",
  Birthday: "birthday",
  "Kitchen Party": "kitchen_party",
  Holiday: "holiday",
  Anniversary: "anniversary",
  "Send-off": "send_off",
  "Custom Ceremony": "custom_ceremony",
};

const eventTypeToCategory: Record<EventType, EventCategory> = {
  wedding: "Wedding",
  graduation: "Graduation",
  birthday: "Birthday",
  kitchen_party: "Kitchen Party",
  holiday: "Holiday",
  anniversary: "Anniversary",
  send_off: "Send-off",
  custom_ceremony: "Custom Ceremony",
};

function categoryLabel(category: EventCategory, language: "en" | "sw") {
  if (language === "en") return category;
  const labels: Record<EventCategory, string> = {
    Wedding: "Harusi",
    Graduation: "Mahafali",
    Birthday: "Siku ya kuzaliwa",
    "Kitchen Party": "Kitchen Party",
    Holiday: "Sikukuu",
    Anniversary: "Maadhimisho",
    "Send-off": "Sherehe ya kuaga",
    "Custom Ceremony": "Sherehe maalum",
  };
  return labels[category];
}

function apiEventToDashboardEvent(
  apiEvent: ApiEvent,
): Event {
  return {
    id: String(apiEvent.id),
    title: apiEvent.title,
    category: eventTypeToCategory[apiEvent.event_type],
    date: apiEvent.event_date,
    venue: apiEvent.venue,
    status:
      apiEvent.status === "active"
        ? "Active"
        : apiEvent.status === "completed"
          ? "Completed"
          : "Draft",
    guestCount: apiEvent.guest_count,
    sentCount: apiEvent.sent_count,
    rsvpCount: apiEvent.rsvp_count,
    checkedInCount: apiEvent.checked_in_count,
    invitationCount: apiEvent.invitation_count,
    testedCount: apiEvent.tested_count,
  };
}

const initialForm: {
  title: string;
  hostFamilyName: string;
  date: string;
  eventTime: string;
  venue: string;
  guestCount: string;
  rsvpDeadline: string;
  rsvpReplyPhone: string;
  cardMessage: string;
  dressCodeText: string;
  dressCodeColors: string[];
  description: string;
} = {
  title: "",
  hostFamilyName: "",
  date: "",
  eventTime: "",
  venue: "",
  guestCount: "",
  rsvpDeadline: "",
  rsvpReplyPhone: "",
  cardMessage: "",
  dressCodeText: "",
  dressCodeColors: [],
  description: "",
};

const createEventDraftKey = "apexecard:create-event-draft";
const createEventCategories = EVENT_CATEGORIES.filter(
  (item): item is EventCategory => item !== "All",
);
const maxTemplateImageBytes = 2 * 1024 * 1024;
const templateImageTypes = ["image/png", "image/jpeg", "image/webp"];

type TemplateSource = "system" | "upload";
interface PendingEventCreation {
  event: ApiEvent;
  payload: string;
}

interface CreateEventDraft {
  step: number;
  category: EventCategory | null;
  template: string | null;
  templateSource: TemplateSource;
  uploadedTemplate: Template | null;
  form: typeof initialForm;
  pendingEvent: PendingEventCreation | null;
}

function writeCreateEventDraft(draft: CreateEventDraft) {
  try {
    window.localStorage.setItem(createEventDraftKey, JSON.stringify(draft));
  } catch {
    // Keep the in-memory draft usable when browser storage is unavailable.
  }
}

function readCreateEventDraft(): CreateEventDraft {
  if (typeof window === "undefined") {
    return {
      step: 1,
      category: null,
      template: null,
      templateSource: "system",
      uploadedTemplate: null,
      form: initialForm,
      pendingEvent: null,
    };
  }

  try {
    const rawDraft = window.localStorage.getItem(createEventDraftKey);

    if (!rawDraft) {
      return {
        step: 1,
        category: null,
        template: null,
        templateSource: "system",
        uploadedTemplate: null,
        form: initialForm,
        pendingEvent: null,
      };
    }

    const draft = JSON.parse(rawDraft) as Partial<CreateEventDraft>;
    const savedCategory =
      draft.category && createEventCategories.includes(draft.category)
        ? draft.category
        : null;
    const savedStep =
      typeof draft.step === "number"
        ? Math.min(Math.max(Math.trunc(draft.step), 1), 4)
        : 1;
    const restoredForm = {
      ...initialForm,
      ...(draft.form ?? {}),
      dressCodeColors: Array.isArray(draft.form?.dressCodeColors)
        ? draft.form.dressCodeColors
        : initialForm.dressCodeColors,
    };
    const oldDefaultColors = ["#FF5733", "#1E3A8A", "#F5E6CC"];
    if (restoredForm.dressCodeColors.some((color) => oldDefaultColors.includes(color))) {
      // Older local drafts stored these as defaults. Remove only those known
      // defaults while keeping any colors the user changed or added.
      restoredForm.dressCodeColors = restoredForm.dressCodeColors.filter((color) => !oldDefaultColors.includes(color));
    }

    return {
      step: savedStep,
      category: savedCategory,
      template: typeof draft.template === "string" ? draft.template : null,
      templateSource: draft.templateSource === "upload" ? "upload" : "system",
      uploadedTemplate:
        draft.uploadedTemplate &&
        typeof draft.uploadedTemplate.name === "string" &&
        typeof draft.uploadedTemplate.image_data_url === "string" &&
        /^data:image\/(png|jpeg|webp);base64,/i.test(draft.uploadedTemplate.image_data_url)
          ? draft.uploadedTemplate
          : null,
      form: restoredForm,
      pendingEvent:
        draft.pendingEvent &&
        Number.isInteger(draft.pendingEvent.event?.id) &&
        draft.pendingEvent.event.id > 0 &&
        typeof draft.pendingEvent.payload === "string"
          ? draft.pendingEvent
          : null,
    };
  } catch {
    window.localStorage.removeItem(createEventDraftKey);
    return {
      step: 1,
      category: null,
      template: null,
      templateSource: "system",
      uploadedTemplate: null,
      form: initialForm,
      pendingEvent: null,
    };
  }
}

export function CreateEventView({
  onCreated,
}: {
  onCreated: (ev: Event) => void;
}) {
  const { showSuccess } = useLoader();
  const isMobile = useIsMobile();
  const { language, t } = useAppPreferences();
  const steps = [
    {
      number: 1,
      label: t(language, "wizard", "stepCategory"),
      description: t(language, "wizard", "stepCategoryDesc"),
    },
    {
      number: 2,
      label: t(language, "wizard", "stepDetails"),
      description: t(language, "wizard", "stepDetailsDesc"),
    },
    {
      number: 3,
      label: t(language, "wizard", "stepTemplate"),
      description: t(language, "wizard", "stepTemplateDesc"),
    },
    {
      number: 4,
      label: t(language, "wizard", "stepReview"),
      description: t(language, "wizard", "stepReviewDesc"),
    },
  ];

  const [step, setStep] = useState(1);

  const [category, setCategory] = useState<EventCategory | null>(null);

  const [template, setTemplate] = useState<string | null>(null);
  const [templateSource, setTemplateSource] = useState<TemplateSource>("system");
  const [uploadedTemplate, setUploadedTemplate] = useState<Template | null>(null);
  const [dbTemplates, setDbTemplates] = useState<Template[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templatesUnavailable, setTemplatesUnavailable] = useState(false);

  const [form, setForm] = useState(initialForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [fieldToFocus, setFieldToFocus] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);

  const [done, setDone] = useState(false);

  const [isCreating, setIsCreating] = useState(false);
  const [pendingEvent, setPendingEvent] = useState<PendingEventCreation | null>(null);
  const pendingEventRef = useRef<PendingEventCreation | null>(null);
  const createRequestInFlight = useRef(false);
  const wizardContentRef = useRef<HTMLDivElement | null>(null);
  const previousStep = useRef(step);

  const [error, setError] = useState("");

  const templates = allTemplates(dbTemplates);
  const filteredTemplates = category
    ? templates.filter(
        (item) => item.category === category || item.category === "All",
      )
    : templates;
  const rawSystemTemplate = templates.find((item) => item.id === template);
  const selectedSystemTemplate =
    !category ||
    !rawSystemTemplate ||
    rawSystemTemplate.category === category ||
    rawSystemTemplate.category === "All"
      ? rawSystemTemplate
      : undefined;
  const selectedTemplate =
    templateSource === "upload" ? uploadedTemplate ?? undefined : selectedSystemTemplate;

  const invitationPreviewEvent: Partial<InvitationEvent> = {
    title: form.title || (language === "sw" ? "Jina la tukio" : "Your event name"),
    event_type: category ? categoryToEventType[category] : "custom_ceremony",
    category: category ?? "Custom Ceremony",
    host_family_name: form.hostFamilyName,
    event_date: form.date || (language === "sw" ? "Tarehe itaongezwa" : "Date to be announced"),
    event_time: form.eventTime || null,
    venue: form.venue || (language === "sw" ? "Ukumbi utaongezwa" : "Venue to be announced"),
    description: form.description,
    status: "draft",
    card_message: form.cardMessage,
    rsvp_deadline: form.rsvpDeadline || null,
    rsvp_reply_phone: form.rsvpReplyPhone,
    dress_code_colors: form.dressCodeColors,
    dress_code_text: form.dressCodeText,
  };

  useEffect(() => {
    queueMicrotask(() => {
      const draft = readCreateEventDraft();

      setStep(draft.step);
      setCategory(draft.category);
      setTemplate(draft.template);
      setTemplateSource(draft.templateSource);
      setUploadedTemplate(draft.uploadedTemplate);
      setForm(draft.form);
      setPendingEvent(draft.pendingEvent);
      pendingEventRef.current = draft.pendingEvent;
      setDraftRestored(true);
    });
  }, []);

  useEffect(() => {
    const stepChanged = previousStep.current !== step;
    if (stepChanged) previousStep.current = step;
    if (!stepChanged && !fieldToFocus) return;

    const target = wizardContentRef.current;
    if (stepChanged && target) {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    }
    const frame = window.requestAnimationFrame(() => {
      if (stepChanged) {
        const heading = target?.querySelector<HTMLElement>("[data-wizard-heading]");
        heading?.focus({ preventScroll: true });
      }
      if (fieldToFocus) {
        document.getElementById(fieldToFocus)?.focus();
        setFieldToFocus("");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fieldToFocus, step]);

  useEffect(() => {
    if (!draftRestored || done) return;

    const hasDraftContent =
      Boolean(category) ||
      Boolean(template) ||
      Boolean(pendingEvent) ||
      Object.entries(form).some(([key, value]) => {
        if (key === "dressCodeColors") return false;
        return Array.isArray(value) ? value.length > 0 : Boolean(value);
      });

    if (!hasDraftContent) {
      window.localStorage.removeItem(createEventDraftKey);
      return;
    }

    const draft: CreateEventDraft = {
      step,
      category,
      template,
      templateSource,
      uploadedTemplate,
      form,
      pendingEvent,
    };

    writeCreateEventDraft(draft);
  }, [category, done, draftRestored, form, pendingEvent, step, template, templateSource, uploadedTemplate]);

  useEffect(() => {
    let mounted = true;

    getTemplates()
      .then((items) => {
        if (mounted) {
          setDbTemplates(items);
          setTemplatesUnavailable(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setDbTemplates([]);
          setTemplatesUnavailable(true);
        }
      })
      .finally(() => {
        if (mounted) setTemplatesLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const validateDetails = () => {
    const errors: Record<string, string> = {};
    if (!form.title.trim()) errors.eventTitle = t(language, "wizard", "titleRequired");
    if (!form.date) errors.eventDate = t(language, "wizard", "dateRequired");
    if (!form.venue.trim()) errors.venue = t(language, "wizard", "venueRequired");
    setFieldErrors(errors);
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid) {
      setError(language === "sw" ? "Tafadhali jaza sehemu zilizoainishwa hapa chini." : "Please complete the required fields below.");
      setFieldToFocus(firstInvalid);
      return false;
    }
    setError("");
    return true;
  };

  const handleTemplateUpload = (file: File | undefined) => {
    if (!file) return;

    if (!templateImageTypes.includes(file.type)) {
      setError(language === "sw" ? "Pakia picha ya PNG, JPG au WebP kwa muundo wa mwaliko." : "Please upload a PNG, JPG, or WebP image for your invitation template.");
      return;
    }

    if (file.size > maxTemplateImageBytes) {
      setError(language === "sw" ? "Picha ya muundo wako lazima iwe MB 2 au chini." : "Your template image must be 2 MB or smaller.");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      setUploadedTemplate({
        id: "uploaded-template",
        name: file.name.replace(/\.[^/.]+$/, "") || "My invitation template",
        category: category || "Custom Ceremony",
        style: "Custom",
        primary_color: "#0F172A",
        accent_color: "#C9A24B",
        background_color: "#F8FAFC",
        text_color: "#0F172A",
        font_family: "Playfair Display",
        layout: "centered",
        image_data_url: String(reader.result),
        is_premium: false,
        is_custom: true,
        description: "Uploaded invitation template",
      });
      setError("");
    };

    reader.onerror = () => {
      setError(language === "sw" ? "Imeshindikana kusoma picha hiyo. Chagua picha nyingine." : "We could not read that image. Please choose another file.");
    };

    reader.readAsDataURL(file);
  };

  const handleCreate = async () => {
    if (createRequestInFlight.current || done || !draftRestored) return;

    if (!category) {
      setError(t(language, "wizard", "selectCategoryError"));
      setFieldToFocus("event-category-0");
      setStep(1);
      return;
    }

    if (!validateDetails()) {
      setStep(2);
      return;
    }

    if (!selectedTemplate) {
      setError(t(language, "wizard", "selectTemplateError"));
      setStep(3);
      return;
    }

    createRequestInFlight.current = true;
    setIsCreating(true);
    setError("");

    let savingDesign = false;

    try {
      const payload = JSON.stringify({
        title: form.title.trim(),
        event_type: categoryToEventType[category],
        host_family_name: form.hostFamilyName.trim(),
        event_date: form.date,
        event_time: form.eventTime || null,
        venue: form.venue.trim(),
        rsvp_deadline: form.rsvpDeadline || null,
        rsvp_reply_phone: form.rsvpReplyPhone.trim(),
        card_message: form.cardMessage.trim(),
        dress_code_colors: form.dressCodeColors.filter(Boolean),
        dress_code_text: form.dressCodeText.trim(),
        description: form.description.trim(),
        status: "draft",
      });

      let savedEvent = pendingEventRef.current;
      if (!savedEvent || savedEvent.payload !== payload) {
        const response = await fetch(
          savedEvent ? `/api/events/${savedEvent.event.id}` : "/api/events",
          {
            method: savedEvent ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
          },
        );
        const data = await response.json();
        if (!response.ok) {
          throw new Error(
            data.detail || data.error || Object.values(data).flat().join(" ") ||
            (savedEvent ? "Unable to update the saved event." : "Unable to create event."),
          );
        }

        savedEvent = { event: data as ApiEvent, payload };
        pendingEventRef.current = savedEvent;
        setPendingEvent(savedEvent);
        // Save the event ID before template upload so a reload can safely retry.
        writeCreateEventDraft({ step, category, template, templateSource, uploadedTemplate, form, pendingEvent: savedEvent });
      }

      savingDesign = true;
      await createCustomTemplate(String(savedEvent.event.id), selectedTemplate);
      savingDesign = false;

      const createdEvent = apiEventToDashboardEvent(
        savedEvent.event,
      );

      onCreated(createdEvent);

      window.localStorage.removeItem(createEventDraftKey);
      pendingEventRef.current = null;
      setPendingEvent(null);
      setDone(true);
      showSuccess();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Something went wrong while saving the event.";
      setError(pendingEventRef.current
        ? savingDesign
          ? `${language === "sw" ? "Event yako imehifadhiwa, lakini design ya kadi haijahifadhiwa. Jaribu tena kukamilisha event hii." : "Your event was saved, but its invitation design could not be saved. Retry to finish saving this same event."} ${detail}`
          : `${language === "sw" ? "Event yako tayari imehifadhiwa, lakini mabadiliko mapya hayajahifadhiwa. Jaribu tena." : "Your event is already saved, but the latest changes could not be saved. Please retry."} ${detail}`
        : detail);
    } finally {
      createRequestInFlight.current = false;
      setIsCreating(false);
    }
  };

  const updateForm = (
    key: keyof typeof initialForm,
    value: string | string[],
  ) => {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
    const errorKey = key === "title" ? "eventTitle" : key === "date" ? "eventDate" : key;
    if (fieldErrors[errorKey]) {
      setFieldErrors((current) => ({ ...current, [errorKey]: "" }));
      setError("");
    }
  };

  if (done) {
    return (
      <div
        style={{
          minHeight: 520,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "30px 0",
        }}
      >
        <div
          className="card-base"
          style={{
            width: "100%",
            maxWidth: 620,
            padding: isMobile ? 28 : 48,
            textAlign: "center",
            border: "1px solid rgba(201,168,76,0.25)",
          }}
        >
          <div
            style={{
              width: 82,
              height: 82,
              borderRadius: "50%",
              margin: "0 auto 24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "rgba(201,168,76,0.12)",
              border: "1px solid rgba(201,168,76,0.35)",
            }}
          >
            <CheckCircle2 size={38} strokeWidth={1.6} aria-hidden="true" />
          </div>

          <h2
            style={{
              margin: "0 0 12px",
              fontFamily: "DM Serif Display, serif",
              fontSize: isMobile ? 30 : 38,
              color: "var(--foreground)",
            }}
          >
            {t(language, "wizard", "createdTitle")}
          </h2>

          <p
            style={{
              color: "var(--muted-foreground)",
              fontSize: 15,
              lineHeight: 1.7,
              maxWidth: 430,
              margin: "0 auto 30px",
            }}
          >
            <strong
              style={{
                color: "var(--accent-text)",
              }}
            >
              {form.title}
            </strong>{" "}
            {t(language, "wizard", "savedMessage")}
          </p>

          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <button
              className="btn-outline"
              style={{
                padding: "12px 24px",
                borderRadius: 10,
              }}
              onClick={() => {
                setStep(1);
                setDone(false);
                setCategory(null);
                setTemplate(null);
                setTemplateSource("system");
                setUploadedTemplate(null);
                setError("");
                setForm(initialForm);
                window.localStorage.removeItem(createEventDraftKey);
              }}
            >
              + {t(language, "wizard", "createAnother")}
            </button>

            <button
              className="btn-gold"
              style={{
                padding: "12px 24px",
                borderRadius: 10,
              }}
              onClick={() => {
                setStep(1);
                setDone(false);
                setCategory(null);
                setTemplate(null);
                setTemplateSource("system");
                setUploadedTemplate(null);
                setError("");
                setForm(initialForm);
                window.localStorage.removeItem(createEventDraftKey);
              }}
            >
              {t(language, "wizard", "viewEvents")} →
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={wizardContentRef}
      className={styles.wizardContent}
      style={{
        maxWidth: 1120,
        margin: "0 auto",
        paddingBottom: 30,
      }}
    >
      <SectionHeader title={t(language, "wizard", "createNewEvent")} />

      <div
        style={{
          marginTop: 10,
          marginBottom: 30,
        }}
      >
        <p
          style={{
            color: "var(--muted-foreground)",
            margin: 0,
            fontSize: 14,
          }}
        >
          {t(language, "wizard", "fourSteps")}
        </p>
      </div>

      {/* STEP PROGRESS */}

      <div
        className={`card-base ${styles.stepProgress}`}
        style={{
          padding: isMobile ? "18px 12px" : "22px 28px",
          marginBottom: 28,
        }}
      >
        <div
          className={styles.stepProgressDesktop}
          style={{
            display: "flex",
          }}
        >
          {steps.map((item, index) => {
            const active = step === item.number;
            const completed = step > item.number;

            return (
              <div
                key={item.number}
                style={{
                  display: "flex",
                  alignItems: "center",
                  flex: index < steps.length - 1 ? 1 : undefined,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 13,
                      fontWeight: 700,
                      background:
                        completed || active
                          ? "var(--accent-text)"
                          : "var(--secondary)",
                      color:
                        completed || active
                          ? "var(--accent-foreground)"
                          : "var(--muted-foreground)",
                      border:
                        active && !completed
                          ? "4px solid rgba(201,168,76,0.2)"
                          : "1px solid var(--border)",
                      boxSizing: "border-box",
                    }}
                  >
                    {completed ? "✓" : item.number}
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color:
                          active || completed
                            ? "var(--foreground)"
                            : "var(--muted-foreground)",
                      }}
                    >
                      {item.label}
                    </div>

                    {!isMobile && (
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--muted-foreground)",
                          marginTop: 3,
                        }}
                      >
                        {item.description}
                      </div>
                    )}
                  </div>
                </div>

                {index < steps.length - 1 && (
                  <div
                    style={{
                      height: 2,
                      flex: 1,
                      minWidth: 24,
                      margin: "0 14px",
                      background:
                        step > item.number
                          ? "var(--accent-text)"
                          : "var(--border)",
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className={styles.stepProgressMobile}>
          <div className={styles.stepProgressMobileHeading}>
            <span>{language === "sw" ? `Hatua ${step} kati ya ${steps.length}` : `Step ${step} of ${steps.length}`}</span>
            <strong>{steps[step - 1]?.label}</strong>
          </div>
          <div
            className={styles.stepProgressMobileTrack}
            role="progressbar"
            aria-label={language === "sw" ? "Maendeleo ya hatua za kuunda event" : "Event creation progress"}
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={step}
          >
            <span style={{ width: `${(step / steps.length) * 100}%` }} />
          </div>
        </div>
      </div>

      {pendingEvent && !isCreating && (
        <div
          role="status"
          className="card-base"
          style={{ marginBottom: 18, padding: "14px 16px", color: "var(--accent-text)", fontSize: 14, lineHeight: 1.6 }}
        >
          {language === "sw"
            ? "Event hii tayari imehifadhiwa. Kamilisha kuhifadhi design ya kadi; ukijaribu tena mfumo utatumia event hii hii."
            : "This event is already saved. Finish saving its invitation design; retrying will use this same event."}
          {templateSource === "upload" && !uploadedTemplate && (language === "sw"
            ? " Chagua tena picha ya design yako."
            : " Please select your design image again.")}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            marginBottom: 22,
            padding: "14px 16px",
            borderRadius: 12,
            background: "rgba(220,38,38,0.10)",
            border: "1px solid rgba(248,113,113,0.25)",
            color: "#f87171",
            fontSize: 14,
          }}
        >
          {error}
        </div>
      )}

      {/* STEP 1 */}

      {step === 1 && (
        <section>
          <StepIntro
            eyebrow="STEP 01"
            title={t(language, "wizard", "celebratingTitle")}
            description={t(language, "wizard", "celebratingDesc")}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobile
                ? "repeat(2, minmax(0, 1fr))"
                : "repeat(4, minmax(0, 1fr))",
              gap: 16,
            }}
          >
            {createEventCategories.map((cat, index) => {
              const selected = category === cat;

              return (
                <button
                  key={cat}
                  type="button"
                  id={`event-category-${index}`}
                  aria-pressed={selected}
                  onClick={() => {
                    setCategory(cat);
                    setTemplate(null);
                    setTemplateSource("system");
                    setUploadedTemplate(null);
                    setError("");
                  }}
                  style={{
                    border: selected
                      ? "1.5px solid var(--accent)"
                      : "1px solid var(--border)",
                    background: selected
                      ? "color-mix(in srgb, var(--accent) 10%, var(--card))"
                      : "var(--card)",
                    borderRadius: 8,
                    padding: isMobile ? "20px 12px" : "24px 16px",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s ease",
                    minHeight: 145,
                  }}
                >
                  <div
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 14,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: categorySurface(cat),
                      color: categoryIconTone(cat),
                      marginBottom: 18,
                    }}
                  >
                    <CategoryIcon category={cat} size={26} />
                  </div>

                  <div
                    style={{
                      color: selected ? "var(--accent-text)" : "var(--foreground)",
                      fontSize: 14,
                      fontWeight: 700,
                    }}
                  >
                    {categoryLabel(cat, language)}
                  </div>

                  {selected && (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 11,
                        color: "var(--accent-text)",
                      }}
                    >
                      ✓ {t(language, "wizard", "selected")}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <ActionBar
            isMobile={isMobile}
            nextLabel={`${t(language, "wizard", "continueDetails")} →`}
            nextDisabled={!category}
            onNext={() => {
              if (!category) {
                setError(t(language, "wizard", "selectCategoryError"));
                setFieldToFocus("event-category-0");
                return;
              }

              setError("");
              setStep(2);
            }}
          />
        </section>
      )}

      {/* STEP 2 */}

      {step === 2 && (
        <section>
          <StepIntro
            eyebrow="STEP 02"
            title={t(language, "wizard", "eventDetailsTitle")}
            description={t(language, "wizard", "eventDetailsDesc")}
          />

          <div
            className="card-base"
            style={{
              padding: isMobile ? 18 : 30,
            }}
          >
            <FormSection
              title={t(language, "wizard", "eventInformation")}
              description={t(language, "wizard", "eventInformationDesc")}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                  gap: 18,
                }}
              >
                <Field
                  id="eventTitle"
                  label={t(language, "wizard", "eventTitle")}
                  required
                  error={fieldErrors.eventTitle}
                  value={form.title}
                  placeholder={`${language === "sw" ? "Mfano" : "e.g."} ${category ? categoryLabel(category, language) : language === "sw" ? "Harusi" : "Wedding"} ${language === "sw" ? "sherehe" : "Celebration"}`}
                  onChange={(value) => updateForm("title", value)}
                />

                <Field
                  id="hostFamilyName"
                  label={t(language, "wizard", "hostName")}
                  value={form.hostFamilyName}
                  optionalLabel={language === "sw" ? "Hiari" : "Optional"}
                  placeholder="e.g. Emmanuel Family"
                  onChange={(value) => updateForm("hostFamilyName", value)}
                />

                <Field
                  id="eventDate"
                  label={t(language, "wizard", "eventDate")}
                  required
                  error={fieldErrors.eventDate}
                  type="date"
                  value={form.date}
                  onChange={(value) => updateForm("date", value)}
                />

                <Field
                  id="eventTime"
                  label={t(language, "wizard", "eventTime")}
                  type="time"
                  value={form.eventTime}
                  optionalLabel={language === "sw" ? "Hiari" : "Optional"}
                  onChange={(value) => updateForm("eventTime", value)}
                />

                <Field
                  id="venue"
                  label={t(language, "wizard", "venue")}
                  required
                  error={fieldErrors.venue}
                  value={form.venue}
                  placeholder="e.g. Hyatt Regency Dar es Salaam"
                  onChange={(value) => updateForm("venue", value)}
                />
              </div>
            </FormSection>

            <DisclosureSection
              title={t(language, "wizard", "rsvpInformation")}
              description={t(language, "wizard", "rsvpInformationDesc")}
              optionalLabel={language === "sw" ? "Hiari" : "Optional"}
            >
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 18 }}>
                <Field id="rsvpDeadline" label={t(language, "wizard", "rsvpDeadline")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} type="date" value={form.rsvpDeadline} onChange={(value) => updateForm("rsvpDeadline", value)} />
                <Field id="rsvpReplyPhone" label={t(language, "wizard", "rsvpReplyPhone")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} type="tel" value={form.rsvpReplyPhone} placeholder="+255 700 000 000" onChange={(value) => updateForm("rsvpReplyPhone", value)} />
              </div>
            </DisclosureSection>

            <DisclosureSection
              title={t(language, "wizard", "invitationContent")}
              description={t(language, "wizard", "invitationContentDesc")}
              optionalLabel={language === "sw" ? "Hiari" : "Optional"}
            >
              <TextAreaField id="cardMessage" label={t(language, "wizard", "cardMessage")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} value={form.cardMessage} rows={4} placeholder={language === "sw" ? "Andika ujumbe mfupi kwa wageni wako..." : "Write a warm message for your guests..."} onChange={(value) => updateForm("cardMessage", value)} />
            </DisclosureSection>

            <DisclosureSection
              title={t(language, "wizard", "dressCode")}
              description={t(language, "wizard", "dressCodeDesc")}
              optionalLabel={language === "sw" ? "Hiari" : "Optional"}
            >
              <Field id="dressCodeText" label={t(language, "wizard", "smsDressCode")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} value={form.dressCodeText} placeholder={t(language, "wizard", "smsDressCodePlaceholder")} onChange={(value) => updateForm("dressCodeText", value.slice(0, 120))} />
              <p style={{ color: "var(--muted-foreground)", fontSize: 12, lineHeight: 1.5, margin: "8px 0 14px" }}>
                {language === "sw" ? "Chagua rangi zinazolingana na dress code yako. Hakuna rangi zinazowekwa moja kwa moja." : "Choose colors that match your dress code. No colors are applied automatically."}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                {form.dressCodeColors.map((color, index) => (
                  <div key={`${color}-${index}`} className={styles.colorRow}>
                    <label className="sr-only" htmlFor={`dress-code-color-${index}`}>{language === "sw" ? `Rangi ya dress code ${index + 1}` : `Dress code color ${index + 1}`}</label>
                    <input id={`dress-code-color-${index}`} type="color" value={color} onChange={(event) => updateForm("dressCodeColors", form.dressCodeColors.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} />
                    <span style={{ color: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>{color.toUpperCase()}</span>
                    <button type="button" className={styles.colorRemove} aria-label={language === "sw" ? `Ondoa rangi ${index + 1}` : `Remove color ${index + 1}`} onClick={() => updateForm("dressCodeColors", form.dressCodeColors.filter((_, itemIndex) => itemIndex !== index))}><X size={16} aria-hidden="true" /></button>
                  </div>
                ))}
                <button type="button" className={styles.colorAction} disabled={form.dressCodeColors.length >= 8} onClick={() => updateForm("dressCodeColors", [...form.dressCodeColors, "#C99A2E"])}><Plus size={15} aria-hidden="true" />{language === "sw" ? "Ongeza rangi" : "Add color"}</button>
              </div>
            </DisclosureSection>

            <DisclosureSection
              title={language === "sw" ? "Idadi ya wageni na maelezo zaidi" : "Guest capacity and more"}
              description={language === "sw" ? "Maelezo haya ni ya hiari na unaweza kuyabadilisha baadaye." : "These details are optional and can be changed later."}
              optionalLabel={language === "sw" ? "Hiari" : "Optional"}
            >
              <div style={{ display: "grid", gap: 18 }}>
                <Field id="guestCount" label={t(language, "wizard", "expectedGuests")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} type="number" value={form.guestCount} placeholder="e.g. 250" onChange={(value) => updateForm("guestCount", value)} />
                <TextAreaField id="eventDescription" label={t(language, "wizard", "eventDescription")} optionalLabel={language === "sw" ? "Hiari" : "Optional"} value={form.description} rows={3} placeholder={language === "sw" ? "Waeleze wageni zaidi kuhusu tukio..." : "Tell your guests more about the event..."} onChange={(value) => updateForm("description", value)} />
              </div>
            </DisclosureSection>
          </div>

          <ActionBar
            isMobile={isMobile}
            backLabel={`← ${t(language, "wizard", "back")}`}
            nextLabel={`${t(language, "wizard", "continueTemplates")} →`}
            onBack={() => {
              setError("");
              setStep(1);
            }}
            onNext={() => {
              if (validateDetails()) {
                setStep(3);
              }
            }}
          />
        </section>
      )}

      {/* STEP 3 */}

      {step === 3 && (
        <section>
          <StepIntro
            eyebrow="STEP 03"
            title={t(language, "wizard", "chooseStyleTitle")}
            description={t(language, "wizard", "chooseStyleDesc")}
          />

          {templatesLoading && <p role="status" style={{ color: "var(--muted-foreground)", fontSize: 13, margin: "-8px 0 16px" }}>{language === "sw" ? "Inapakia miundo iliyohifadhiwa…" : "Loading saved templates…"}</p>}
          {!templatesLoading && templatesUnavailable && <p role="status" style={{ color: "var(--muted-foreground)", fontSize: 13, margin: "-8px 0 16px" }}>{language === "sw" ? "Baadhi ya miundo iliyohifadhiwa haipatikani. Miundo ya msingi bado ipo." : "Some saved templates are unavailable. Built-in templates are still available."}</p>}

          <div
            role="group"
            aria-label={language === "sw" ? "Chanzo cha muundo" : "Template source"}
            style={{
              display: "grid",
              gridTemplateColumns: isMobile ? "1fr" : "repeat(2, minmax(0, 1fr))",
              gap: 12,
              marginBottom: 22,
            }}
          >
            {[
              ["system", language === "sw" ? "Miundo iliyopo" : "System templates", language === "sw" ? "Chagua muundo tayari kwa tukio lako." : "Choose a ready-made design for your event."],
              ["upload", language === "sw" ? "Pakia muundo wako" : "Upload your own", language === "sw" ? "Pakia picha ya mwaliko uitumie kama muundo wa tukio." : "Upload an invitation image to use as this event's template."],
            ].map(([source, title, description]) => {
              const active = templateSource === source;
              return (
                <button
                  key={source}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setTemplateSource(source as TemplateSource);
                    setError("");
                  }}
                  style={{
                    border: active ? "2px solid var(--accent)" : "1px solid var(--border)",
                    borderRadius: 8,
                    padding: "16px 18px",
                    background: active ? "color-mix(in srgb, var(--accent) 10%, var(--card))" : "var(--card)",
                    color: "var(--foreground)",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
                  <div style={{ color: "var(--muted-foreground)", fontSize: 13, marginTop: 4 }}>{description}</div>
                </button>
              );
            })}
          </div>

          {templateSource === "system" ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
                gap: 18,
              }}
            >
              {filteredTemplates.length === 0 ? (
                <div className="card-base" style={{ gridColumn: "1 / -1", padding: 24, color: "var(--muted-foreground)", fontSize: 14 }}>
                  {t(language, "wizard", "noTemplates")}
                </div>
              ) : (
                filteredTemplates.map((item) => (
                  <TemplateCard
                    key={item.id}
                    template={item}
                    selected={template === item.id}
                    onSelect={(selectedItem) => {
                      setTemplate(selectedItem.id);
                      setError("");
                    }}
                  />
                ))
              )}
            </div>
          ) : (
            <div
              className="card-base"
              style={{
                padding: isMobile ? 18 : 24,
                display: "grid",
                gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) minmax(260px, 0.8fr)",
                gap: 24,
                alignItems: "start",
              }}
            >
              <div>
                <label htmlFor="custom-template-upload" style={{ display: "block", color: "var(--foreground)", fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
                  {language === "sw" ? "Muundo wa mwaliko" : "Invitation design"}
                </label>
                <input
                  id="custom-template-upload"
                  type="file"
                  accept={templateImageTypes.join(",")}
                  onChange={(event) => handleTemplateUpload(event.target.files?.[0])}
                  style={{ width: "100%", color: "var(--foreground)" }}
                />
                <p style={{ color: "var(--muted-foreground)", fontSize: 12, lineHeight: 1.5, margin: "8px 0 20px" }}>
                  {language === "sw" ? "PNG, JPG au WebP hadi MB 2. Picha yako itahifadhiwa kama muundo maalum wa tukio hili." : "PNG, JPG, or WebP up to 2 MB. Your image is saved as this event's custom template."}
                </p>
                <label htmlFor="custom-template-name" style={{ display: "block", color: "var(--foreground)", fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
                  {language === "sw" ? "Jina la muundo" : "Template name"}
                </label>
                <input
                  id="custom-template-name"
                  value={uploadedTemplate?.name || ""}
                  disabled={!uploadedTemplate}
                  placeholder="My invitation template"
                  onChange={(event) => {
                    const name = event.target.value;
                    setUploadedTemplate((current) => current ? { ...current, name } : current);
                  }}
                  style={{ width: "100%", minHeight: 44, padding: "0 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--foreground)" }}
                />
              </div>
              <div>
                <div
                  style={{
                    aspectRatio: "4 / 5",
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: uploadedTemplate?.image_data_url
                      ? uploadedTemplate.background_color + " url(" + uploadedTemplate.image_data_url + ") center / cover no-repeat"
                      : "var(--secondary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--muted-foreground)",
                    fontSize: 13,
                    textAlign: "center",
                    padding: 20,
                  }}
                >
                  {!uploadedTemplate && (language === "sw" ? "Muonekano wa muundo uliopakia utaonekana hapa" : "Your uploaded design preview will appear here")}
                </div>
                {uploadedTemplate && (
                  <div style={{ color: "var(--accent-text)", fontSize: 13, fontWeight: 700, marginTop: 10 }}>
                    {language === "sw" ? "Muundo uliopakia umechaguliwa" : "Uploaded template selected"}
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedTemplate && (
            <aside className="card-base" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) minmax(220px, .75fr)", alignItems: "center", gap: 20, marginTop: 20, padding: isMobile ? 16 : 22 }}>
              <div>
                <p style={{ margin: "0 0 6px", color: "var(--accent-text)", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase" }}>{language === "sw" ? "MUONEKANO WAKO" : "YOUR PERSONALIZED PREVIEW"}</p>
                <h3 style={{ margin: "0 0 8px", color: "var(--foreground)", fontFamily: "DM Serif Display, serif", fontSize: 21 }}>{selectedTemplate.name}</h3>
                <p style={{ margin: 0, color: "var(--muted-foreground)", fontSize: 13, lineHeight: 1.6 }}>{language === "sw" ? "Muonekano huu unaonyesha taarifa ulizoweka. Kadi za wageni na QR za kipekee hutengenezwa baada ya kuongeza wageni." : "This preview uses the details you entered. Guest-specific cards and unique QR codes are created after you add guests."}</p>
              </div>
              <div>
                <InvitationCardPreview event={invitationPreviewEvent} guest={{ full_name: language === "sw" ? "Mgeni wa mfano" : "Sample guest" }} template={selectedTemplate} message={form.cardMessage} />
                <p className={styles.previewNote}>{language === "sw" ? "Mgeni wa mfano. QR halisi itaongezwa wakati wa kutengeneza kadi." : "Sample guest. A real QR code is added when you generate a guest card."}</p>
              </div>
            </aside>
          )}

          <ActionBar
            isMobile={isMobile}
            backLabel={`← ${t(language, "wizard", "back")}`}
            nextLabel={`${t(language, "wizard", "reviewEvent")} →`}
            nextDisabled={!selectedTemplate}
            onBack={() => {
              setError("");
              setStep(2);
            }}
            onNext={() => {
              if (!selectedTemplate) {
                setError(t(language, "wizard", "selectTemplateError"));
                return;
              }

              setError("");
              setStep(4);
            }}
          />
        </section>
      )}

      {/* STEP 4 */}

      {step === 4 && (
        <section>
          <StepIntro
            eyebrow="STEP 04"
            title={t(language, "wizard", "reviewTitle")}
            description={t(language, "wizard", "reviewDesc")}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobile ? "1fr" : "1.1fr 0.9fr",
              gap: 20,
              alignItems: "start",
            }}
          >
            {/* EVENT SUMMARY */}

            <div
              className="card-base"
              style={{
                padding: isMobile ? 20 : 28,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: isMobile ? "stretch" : "flex-start",
                  justifyContent: "space-between",
                  flexDirection: isMobile ? "column" : "row",
                  gap: 16,
                  paddingBottom: 22,
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      width: 58,
                      height: 58,
                      borderRadius: 16,
                      flexShrink: 0,
                      background: categorySurface(category!),
                      color: categoryIconTone(category!),
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <CategoryIcon category={category!} size={28} />
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: "0.08em",
                        color: "var(--accent-text)",
                        textTransform: "uppercase",
                        marginBottom: 5,
                      }}
                    >
                      {t(language, "wizard", "eventSummary")}
                    </div>

                    <h2
                      style={{
                        margin: 0,
                        fontFamily: "DM Serif Display, serif",
                        fontSize: isMobile ? 24 : 30,
                        color: "var(--foreground)",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {form.title}
                    </h2>

                    <div
                      style={{
                        marginTop: 7,
                        fontSize: 13,
                        color: "var(--muted-foreground)",
                      }}
                    >
                      {categoryLabel(category!, language)} · {t(language, "wizard", "draftEvent")}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-outline"
                  style={{
                    minHeight: 44,
                    padding: "0 14px",
                    borderRadius: 8,
                    flexShrink: 0,
                    fontSize: 13,
                    width: isMobile ? "100%" : undefined,
                  }}
                  onClick={() => setStep(2)}
                >
                  {t(language, "wizard", "editDetails")}
                </button>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                  gap: 12,
                  marginTop: 22,
                }}
              >
                <ReviewItem
                  icon={CalendarDays}
                  label={t(language, "wizard", "eventDate")}
                  value={form.date || t(language, "wizard", "notSpecified")}
                />

                <ReviewItem
                  icon={Clock3}
                  label={t(language, "wizard", "eventTime")}
                  value={form.eventTime || t(language, "wizard", "notSpecified")}
                />

                <ReviewItem
                  icon={MapPin}
                  label={t(language, "wizard", "venue")}
                  value={form.venue || t(language, "wizard", "notSpecified")}
                />

                <ReviewItem
                  icon={UsersRound}
                  label={t(language, "wizard", "expectedGuests")}
                  value={form.guestCount || t(language, "wizard", "notSpecified")}
                />

                <ReviewItem
                  icon={UsersRound}
                  label={t(language, "wizard", "hostFamily")}
                  value={
                    form.hostFamilyName || t(language, "wizard", "notSpecified")
                  }
                />

                <ReviewItem
                  icon={Phone}
                  label={t(language, "wizard", "rsvpReplyPhone")}
                  value={
                    form.rsvpReplyPhone || t(language, "wizard", "notSpecified")
                  }
                />

                <ReviewItem
                  icon={Hourglass}
                  label={t(language, "wizard", "rsvpDeadline")}
                  value={
                    form.rsvpDeadline || t(language, "wizard", "notSpecified")
                  }
                />

                <ReviewItem
                  icon={Palette}
                  label={t(language, "wizard", "invitationTemplate")}
                  value={
                    selectedTemplate?.name || t(language, "wizard", "notSelected")
                  }
                />
              </div>

              {form.cardMessage && (
                <div
                  style={{
                    marginTop: 22,
                    padding: 16,
                    borderRadius: 12,
                    background: "var(--secondary)",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--muted-foreground)",
                      marginBottom: 8,
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                    }}
                  >
                    {t(language, "wizard", "cardMessage")}
                  </div>

                  <div
                    style={{
                      fontSize: 14,
                      color: "var(--foreground)",
                      lineHeight: 1.7,
                    }}
                  >
                    {form.cardMessage}
                  </div>
                </div>
              )}

              {(form.dressCodeText.trim() || form.dressCodeColors.length > 0) && <div style={{ marginTop: 22 }}>
                <div
                  style={{
                    fontSize: 11,
                    color: "var(--muted-foreground)",
                    marginBottom: 10,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  {t(language, "wizard", "dressCodeColors")}
                </div>
                {form.dressCodeText.trim() && (
                  <p style={{ color: "var(--foreground)", marginBottom: 12 }}>
                    {t(language, "wizard", "smsDressCode")}: {form.dressCodeText}
                  </p>
                )}

                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  {form.dressCodeColors.length ? form.dressCodeColors.map((color) => (
                    <div
                      key={color}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "7px 10px",
                        borderRadius: 20,
                        background: "var(--secondary)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: "50%",
                          background: color,
                          border: "1px solid rgba(255,255,255,0.2)",
                        }}
                      />

                      <span
                        style={{
                          fontSize: 11,
                          color: "var(--muted-foreground)",
                        }}
                      >
                        {color.toUpperCase()}
                      </span>
                    </div>
                  )) : <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>{language === "sw" ? "Hakuna rangi zilizochaguliwa" : "No colors selected"}</span>}
                </div>
              </div>}

              {form.description.trim() && (
                <div style={{ marginTop: 18, padding: 16, borderRadius: 12, background: "var(--secondary)" }}>
                  <div style={{ fontSize: 11, color: "var(--muted-foreground)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.05em" }}>{t(language, "wizard", "eventDescription")}</div>
                  <div style={{ fontSize: 14, color: "var(--foreground)", lineHeight: 1.7 }}>{form.description}</div>
                </div>
              )}
            </div>

            {/* TEMPLATE PREVIEW */}

            <div
              className="card-base"
              style={{
                padding: isMobile ? 20 : 28,
                position: isMobile ? "static" : "sticky",
                top: 20,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  marginBottom: 10,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "var(--accent-text)",
                    textTransform: "uppercase",
                  }}
                >
                  {t(language, "wizard", "selectedDesign")}
                </div>
                <button
                  type="button"
                  className="btn-outline"
                  style={{
                    minHeight: 44,
                    padding: "0 14px",
                    borderRadius: 8,
                    fontSize: 13,
                  }}
                  onClick={() => setStep(3)}
                >
                  {t(language, "wizard", "editTemplate")}
                </button>
              </div>

              <h3
                style={{
                  margin: "0 0 20px",
                  fontFamily: "DM Serif Display, serif",
                  fontSize: 22,
                  color: "var(--foreground)",
                }}
              >
                {selectedTemplate?.name ||
                  t(language, "wizard", "invitationTemplate")}
              </h3>

              {selectedTemplate ? (
                <>
                  <InvitationCardPreview event={invitationPreviewEvent} guest={{ full_name: language === "sw" ? "Mgeni wa mfano" : "Sample guest" }} template={selectedTemplate} message={form.cardMessage} />
                  <p className={styles.previewNote}>{language === "sw" ? "Muonekano wa mfano. Hakuna kadi ya mgeni wala QR halisi iliyotengenezwa bado." : "Sample preview. No guest card or real QR code has been generated yet."}</p>
                </>
              ) : (
                <div className="card-base" style={{ padding: 24, color: "var(--muted-foreground)", textAlign: "center" }}>{t(language, "wizard", "selectTemplateError")}</div>
              )}

              <div
                style={{
                  marginTop: 18,
                  padding: 14,
                  borderRadius: 10,
                  background: "rgba(201,168,76,0.07)",
                  border: "1px solid rgba(201,168,76,0.15)",
                  color: "var(--muted-foreground)",
                  fontSize: 12,
                  lineHeight: 1.6,
                }}
              >
                {t(language, "wizard", "createdAsDraft")}
              </div>
            </div>
          </div>

          <ActionBar
            isMobile={isMobile}
            backLabel={`← ${t(language, "wizard", "back")} ${t(
              language,
              "wizard",
              "stepTemplate",
            )}`}
            nextLabel={
              isCreating
                ? t(language, "wizard", "creatingEvent")
                : pendingEvent
                  ? language === "sw" ? "Jaribu kuhifadhi design tena" : "Retry saving design"
                  : t(language, "wizard", "createEventButton")
            }
            nextDisabled={isCreating || !draftRestored}
            onBack={() => setStep(3)}
            onNext={handleCreate}
          />
        </section>
      )}
    </div>
  );
}

function StepIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div
      style={{
        marginBottom: 24,
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: "0.1em",
          color: "var(--accent-text)",
          marginBottom: 8,
        }}
      >
        {eyebrow}
      </div>

      <h2
        data-wizard-heading
        tabIndex={-1}
        style={{
          margin: 0,
          fontFamily: "DM Serif Display, serif",
          fontSize: 28,
          color: "var(--foreground)",
        }}
      >
        {title}
      </h2>

      <p
        style={{
          margin: "8px 0 0",
          color: "var(--muted-foreground)",
          fontSize: 14,
        }}
      >
        {description}
      </p>
    </div>
  );
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        style={{
          marginBottom: 18,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            color: "var(--foreground)",
          }}
        >
          {title}
        </h3>

        <p
          style={{
            margin: "5px 0 0",
            fontSize: 12,
            color: "var(--muted-foreground)",
          }}
        >
          {description}
        </p>
      </div>

      {children}
    </div>
  );
}

function DisclosureSection({
  title,
  description,
  optionalLabel,
  children,
}: {
  title: string;
  description: string;
  optionalLabel: string;
  children: React.ReactNode;
}) {
  return (
    <details className={styles.disclosure}>
      <summary>
        <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
          <span>{title}</span>
          <span style={{ color: "var(--muted-foreground)", fontSize: 12, fontWeight: 400, lineHeight: 1.45 }}>{description}</span>
        </span>
        <span style={{ color: "var(--muted-foreground)", fontSize: 11, fontWeight: 500, flexShrink: 0 }}>{optionalLabel}</span>
      </summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}

function Field({
  id,
  label,
  value,
  placeholder,
  type = "text",
  required = false,
  optionalLabel,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  type?: string;
  required?: boolean;
  optionalLabel?: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        style={{
          display: "block",
          fontSize: 12,
          fontWeight: 600,
          color: "var(--foreground)",
          marginBottom: 8,
        }}
      >
        {label}

        {required && (
          <span
            style={{
              color: "var(--accent-text)",
              marginLeft: 4,
            }}
          >
            *
          </span>
        )}
        {!required && optionalLabel && (
          <span style={{ color: "var(--muted-foreground)", fontSize: 11, fontWeight: 400, marginLeft: 6 }}>{optionalLabel}</span>
        )}
      </label>

      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        type={type}
        required={required}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{
          width: "100%",
          minHeight: 46,
          padding: "0 14px",
          borderRadius: 10,
          boxSizing: "border-box",
          background: "var(--background)",
          color: "var(--foreground)",
          border: "1px solid var(--border)",
          outline: "none",
          fontSize: 14,
        }}
        className={styles.fieldInput}
      />
      {error && <p id={`${id}-error`} className={styles.fieldError} role="alert">{error}</p>}
    </div>
  );
}

function TextAreaField({
  id,
  label,
  value,
  placeholder,
  rows,
  optionalLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  rows?: number;
  optionalLabel?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        style={{
          display: "block",
          fontSize: 12,
          fontWeight: 600,
          color: "var(--foreground)",
          marginBottom: 8,
        }}
      >
        {label}{optionalLabel && <span style={{ color: "var(--muted-foreground)", fontSize: 11, fontWeight: 400, marginLeft: 6 }}>{optionalLabel}</span>}
      </label>

      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        style={{
          width: "100%",
          padding: "13px 14px",
          borderRadius: 10,
          boxSizing: "border-box",
          resize: "vertical",
          background: "var(--background)",
          color: "var(--foreground)",
          border: "1px solid var(--border)",
          outline: "none",
          fontSize: 14,
          lineHeight: 1.6,
        }}
        className={styles.fieldTextArea}
      />
    </div>
  );
}

function ReviewItem({
  icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  const ItemIcon = icon;
  return (
    <div
      style={{
        padding: "13px 14px",
        borderRadius: 12,
        background: "var(--secondary)",
        border: "1px solid var(--border)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 7,
          color: "var(--muted-foreground)",
          fontSize: 11,
          marginBottom: 6,
        }}
      >
        <ItemIcon size={15} strokeWidth={1.8} aria-hidden="true" />

        <span>{label}</span>
      </div>

      <div
        style={{
          color: "var(--foreground)",
          fontSize: 13,
          fontWeight: 600,
          wordBreak: "break-word",
        }}
      >
        {value}
      </div>
    </div>
  );
}

function ActionBar({
  isMobile,
  backLabel,
  nextLabel,
  nextDisabled,
  onBack,
  onNext,
}: {
  isMobile: boolean;
  backLabel?: string;
  nextLabel: string;
  nextDisabled?: boolean;
  onBack?: () => void;
  onNext: () => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
        marginTop: 28,
        flexDirection: isMobile ? "column-reverse" : "row",
      }}
    >
      <div>
        {onBack && (
          <button
            type="button"
            className="btn-outline"
            style={{
              padding: "12px 22px",
              borderRadius: 10,
              width: isMobile ? "100%" : undefined,
            }}
            onClick={onBack}
          >
            {backLabel}
          </button>
        )}
      </div>

      <button
        type="button"
        className="btn-gold"
        disabled={nextDisabled}
        style={{
          padding: "12px 26px",
          borderRadius: 10,
          opacity: nextDisabled ? 0.5 : 1,
          cursor: nextDisabled ? "not-allowed" : "pointer",
          width: isMobile ? "100%" : undefined,
        }}
        onClick={onNext}
      >
        {nextLabel}
      </button>
    </div>
  );
}
