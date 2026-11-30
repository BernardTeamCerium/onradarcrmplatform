import type { Client } from "./types";

/** Client tabs an admin can hide from the client's own logins (Summary always shows). */
export const HIDEABLE_TABS = [
  { key: "numbers", label: "Enter numbers" },
  { key: "reports", label: "Reports" },
  { key: "pipeline", label: "Pipeline" },
  { key: "calendar", label: "Calendar" },
  { key: "leads", label: "Leads" },
] as const;

export const tabHidden = (client: Client, key: string) => !!client.hiddenTabs?.includes(key);
