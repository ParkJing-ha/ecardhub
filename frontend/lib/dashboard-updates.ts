export const DASHBOARD_DATA_CHANGED = "dashboard:data-changed";

/** Refresh dashboard summaries after a successful write in this browser. */
export function notifyDashboardDataChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(DASHBOARD_DATA_CHANGED));
  }
}
