import { FEEDBACK_ENDPOINT } from "./config.js";

export const FEEDBACK_SUBJECT = "Wild Guesses feedback";

export function feedbackAddress() {
  const parts = FEEDBACK_ENDPOINT.split("/");
  return parts[parts.length - 1] || "";
}

export function buildFeedbackPayload(fields) {
  return {
    name: String(fields.name || "").trim(),
    first_game: fields.firstGame,
    mode: fields.mode,
    rating: String(fields.rating),
    comments: String(fields.comments || "").trim(),
    _subject: FEEDBACK_SUBJECT,
    _captcha: "false",
    _honey: fields.honey || "",
  };
}

export function feedbackMailto(fields) {
  const payload = buildFeedbackPayload(fields);
  const body = [
    `Name: ${payload.name || "(not given)"}`,
    `First pick: ${payload.first_game}`,
    `Mode: ${payload.mode}`,
    `MVP rating: ${payload.rating}`,
    `Comments: ${payload.comments}`,
  ].join("\n");
  return `mailto:${feedbackAddress()}?subject=${encodeURIComponent(payload._subject)}&body=${encodeURIComponent(body)}`;
}

export async function postFeedback(fields) {
  const payload = buildFeedbackPayload(fields);
  if (String(payload._honey).trim() !== "") {
    return { ok: true, skipped: true, status: 0, body: "" };
  }
  const response = await fetch(FEEDBACK_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  let data = null;
  try {
    data = JSON.parse(body);
  } catch {
    data = null;
  }
  const flagged =
    data && (data.success === false || data.success === "false");
  if (!response.ok || flagged) {
    const message =
      (data && (data.message || data.error)) ||
      body.slice(0, 240) ||
      response.statusText;
    const error = new Error(message || "Send failed");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return { ok: true, skipped: false, status: response.status, body, data };
}
