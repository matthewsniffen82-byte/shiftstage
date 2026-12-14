// Keep published versions unchanged: acceptance records retain this exact text.
export const ACCESS_TERMS_VERSION = "2026-11-11";
export const ACCESS_TERMS_HREF = "/terms/vip-table/2026-11-11";
export const ACCESS_TERMS_TITLE = "VIP & Table Access Terms";
export const TABLE_REQUEST_NOTICE = "This is a shared table link. Anyone using it can see and cancel this table’s open requests. Requests go to club staff and do not confirm a booking or dancer agreement. Do not include sensitive information.";
export const VIP_ACCESS_PARAGRAPHS = [
  "Your club’s owners and managers can see your name and VIP requests. Selected dancers can receive anonymous visit details.",
  "Requests depend on dancer availability and voluntary agreement; sending one does not confirm a booking.",
  "MyDancr records your acceptance, including both terms versions and time. This does not sign you up for marketing.",
] as const;
export const VIP_ACCESS_NOTICE = VIP_ACCESS_PARAGRAPHS.join(" ");
