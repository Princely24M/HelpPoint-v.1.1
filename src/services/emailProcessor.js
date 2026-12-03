
function cleanEmailBody(body, bodyType) {
  if (bodyType === "html") {
    return body
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  return body.trim();
}

function prepareTicketFromEmail(email) {
  if (!email.messageId || !email.sender) {
    throw new Error("Email is missing required information.");
  }

  return {
    source: "email",
    externalMessageId: email.messageId,
    requesterEmail: email.sender.toLowerCase().trim(),
    requesterName: email.senderName,
    title: email.subject,
    description: cleanEmailBody(email.body, email.bodyType),
    receivedAt: email.receivedDateTime
  };
}

module.exports = {
  cleanEmailBody,
  prepareTicketFromEmail
};
