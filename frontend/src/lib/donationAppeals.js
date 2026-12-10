/**
 * The Donor Portal's Donation Appeals page (Business Rules 25 and 40): order, sections, counts, status wording and the
 * answer note's check. The page only draws what these return; the server still decides every answer.
 */

/** The server's limits on the note sent with an answer (AppealResponsePayload: 5 to 500 characters, trimmed). */
export const APPEAL_NOTE_MIN = 5;
export const APPEAL_NOTE_MAX = 500;

/**
 * Where an appeal stands: "waiting" (not answered), "accepted" or "declined". The newer `response` wins; an appeal
 * accepted before answers carried one only has the older `accepted` flag (the same reading as the dashboard's chart).
 */
export function appealState(appeal) {
  if (appeal?.response === "ACCEPTED") return "accepted";
  if (appeal?.response === "DECLINED") return "declined";
  return appeal?.accepted ? "accepted" : "waiting";
}

/** Appeals still waiting for an answer first, then the answered ones; newest first within each. Never mutates. */
export function sortDonationAppeals(appeals) {
  return [...appeals].sort((left, right) => {
    const waitingFirst = Number(appealState(left) !== "waiting") - Number(appealState(right) !== "waiting");
    return waitingFirst || String(right.createdAt).localeCompare(String(left.createdAt));
  });
}

/** Adds or updates appeals by id (a push, or the answer just sent), ignoring other notification types. */
export function mergeDonationAppeals(current, incoming) {
  const appealsById = new Map(current.map((appeal) => [appeal.id, appeal]));

  for (const appeal of incoming) {
    if (appeal.type !== "DONATION_APPEAL") continue;
    appealsById.set(appeal.id, { ...appealsById.get(appeal.id), ...appeal });
  }

  return sortDonationAppeals([...appealsById.values()]);
}

/** How many appeals in all, waiting for an answer, and answered: the page's view switch shows them. */
export function appealCounts(appeals) {
  const list = Array.isArray(appeals) ? appeals : [];
  const waiting = list.filter((appeal) => appealState(appeal) === "waiting").length;
  return { all: list.length, waiting, answered: list.length - waiting };
}

/** The view switch's three choices, in order. */
export const APPEAL_VIEWS = [
  { value: "all", label: "All" },
  { value: "waiting", label: "Waiting" },
  { value: "answered", label: "Answered" },
];

/**
 * The page's sections for the chosen view ("all", "waiting" or "answered"), each newest first, leaving out an empty
 * one: [{ key, title, appeals }].
 */
export function appealSections(appeals, view = "all") {
  const sorted = sortDonationAppeals(Array.isArray(appeals) ? appeals : []);
  const sections = [
    { key: "waiting", title: "Waiting for your answer", appeals: sorted.filter((a) => appealState(a) === "waiting") },
    { key: "answered", title: "Answered", appeals: sorted.filter((a) => appealState(a) !== "waiting") },
  ];
  return sections.filter((section) => section.appeals.length > 0 && (view === "all" || view === section.key));
}

/** What an empty view says: nothing received at all, nothing waiting, or nothing answered yet. */
export function emptyAppealsMessage(view, counts, hasBloodGroup = true) {
  if (counts.all === 0) {
    return hasBloodGroup
      ? { title: "No appeals yet", text: "When a blood bank runs short of your blood group, its appeal will appear here." }
      : {
        title: "No appeals yet",
        text: "Your blood group isn't recorded yet, so blood banks can't send you appeals. It is added when a blood bank tests your blood.",
      };
  }
  if (view === "waiting") return { title: "You're all caught up", text: "Every appeal you received has an answer." };
  return { title: "Nothing answered yet", text: "Appeals you answer will be kept here." };
}

/** Each state's label and colour, as the status chip shows it (the dashboard's chart words it the same way). */
export const APPEAL_STATUS = {
  waiting: { label: "Waiting for you", tone: "amber" },
  accepted: { label: "You said yes", tone: "green" },
  declined: { label: "You said no", tone: "slate" },
};

/** The answer form's wording for "yes" (ACCEPTED) or "no" (DECLINED). */
export function appealAnswerPrompt(decision, bankName) {
  const bank = bankName || "the blood bank";
  return decision === "ACCEPTED"
    ? {
      title: "You can donate",
      label: `Note for ${bank}`,
      placeholder: "For example: I can come on Saturday morning.",
      submit: "Send yes",
    }
    : {
      title: "You can't donate this time",
      label: `Note for ${bank}`,
      placeholder: "For example: I am travelling this week.",
      submit: "Send no",
    };
}

/** The note's problem, worded for the donor, or null when it will be accepted (trimmed, 5 to 500 characters). */
export function appealNoteProblem(note) {
  const length = String(note ?? "").trim().length;
  if (length < APPEAL_NOTE_MIN) return `Write at least ${APPEAL_NOTE_MIN} characters so the blood bank understands.`;
  if (length > APPEAL_NOTE_MAX) return `Use no more than ${APPEAL_NOTE_MAX} characters.`;
  return null;
}
