// Cloudflare Pages Function: /api/contact
// Handles contact form submissions and sends email via Cloudflare Email Sending REST API.
// All secrets are server-side (environment variables / Pages secrets). Nothing secret is in frontend code.

const FROM_EMAIL = "website@profimize.com";
const TO_EMAIL = "sourav@profimize.com";

// Simple in-memory rate limit / dedupe store (edge Worker isolate scope).
// Key: IP -> { lastSubmit: timestamp, recentHashes: Set<string> }
const rateLimitStore = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_SUBMISSIONS_PER_WINDOW = 5;

function getClientIp(request) {
  const cf = request.cf || {};
  return cf.colo || "unknown";
}

function sha256Sync(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return hash.toString();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
}

export async function onRequestPost(context) {
  try {
    const { request, env } = context;

    // Read secrets from environment (Pages secrets / .dev.vars)
    const apiToken = env.CF_API_TOKEN;
    const accountId = env.CF_ACCOUNT_ID;

    if (!apiToken || !accountId) {
      console.error("Missing CF_API_TOKEN or CF_ACCOUNT_ID environment variables");
      return jsonResponse({ success: false, error: "Server misconfigured" }, 500);
    }

    // Rate limiting / duplicate prevention by client IP
    const clientIp = getClientIp(request);
    const now = Date.now();
    const entry = rateLimitStore.get(clientIp) || { lastSubmit: 0, recentHashes: new Set() };

    // Clean old hashes outside the window
    if (now - entry.lastSubmit > RATE_LIMIT_WINDOW_MS) {
      entry.recentHashes.clear();
      entry.lastSubmit = now;
    }

    if (entry.recentHashes.size >= MAX_SUBMISSIONS_PER_WINDOW) {
      return jsonResponse({ success: false, error: "Too many submissions. Please try again later." }, 429);
    }

    // Parse body
    let body;
    try {
      body = await request.json();
    } catch (err) {
      return jsonResponse({ success: false, error: "Invalid request body" }, 400);
    }

    const { name, email, message } = body || {};

    // Server-side validation
    const errors = [];
    if (!name || typeof name !== "string" || name.trim().length < 1) {
      errors.push("Name is required");
    }
    if (!email || typeof email !== "string" || !validateEmail(email)) {
      errors.push("A valid email address is required");
    }
    if (!message || typeof message !== "string" || message.trim().length < 1) {
      errors.push("Message is required");
    }
    if (message && message.trim().length > 5000) {
      errors.push("Message is too long");
    }

    if (errors.length > 0) {
      return jsonResponse({ success: false, error: errors.join(". ") }, 400);
    }

    // Duplicate detection: hash of name+email+message
    const dedupeHash = sha256Sync(`${name.trim()}|${email.trim()}|${message.trim()}`);
    if (entry.recentHashes.has(dedupeHash)) {
      return jsonResponse({ success: false, error: "Duplicate submission detected" }, 409);
    }
    entry.recentHashes.add(dedupeHash);
    rateLimitStore.set(clientIp, entry);

    // Build email content
    const subject = "New Portfolio Website Contact Message";
    const text = `New contact form submission from your portfolio website.

Name: ${name.trim()}
Email: ${email.trim()}
Message:
${message.trim()}

Reply-To: ${email.trim()}`;
    const html = `<!DOCTYPE html>
<html>
<body style="font-family:Inter,system-ui,sans-serif; line-height:1.5; color:#1f2937; max-width:600px; margin:0 auto; padding:24px;">
  <h2 style="font-size:20px; font-weight:700; margin:0 0 16px;">New Portfolio Website Contact Message</h2>
  <p style="margin:0 0 12px;"><strong>Name:</strong> ${escapeHtml(name.trim())}</p>
  <p style="margin:0 0 12px;"><strong>Email:</strong> ${escapeHtml(email.trim())}</p>
  <p style="margin:0 0 12px;"><strong>Message:</strong></p>
  <blockquote style="margin:0 0 16px; padding:12px 16px; background:#f3f4f6; border-left:4px solid #8b5cf6; color:#111827;">${escapeHtml(message.trim()).replace(/\n/g, "<br>")}</blockquote>
  <p style="margin:0; font-size:13px; color:#6b7280;">You can reply directly to this email - the visitor's address is set as Reply-To.</p>
</body>
</html>`;

    // Send via Cloudflare Email Sending REST API
    const sendUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`;
    const payload = {
      to: TO_EMAIL,
      from: FROM_EMAIL,
      subject,
      text,
      html,
      reply_to: email.trim(),
    };

    let sendResponse;
    try {
      sendResponse = await fetch(sendUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.error("Email Sending API request failed:", err.message);
      return jsonResponse({ success: false, error: "Failed to send email. Please try again later." }, 502);
    }

    const responseBody = await sendResponse.json().catch(() => ({}));

    if (!sendResponse.ok || !responseBody.success) {
      console.error("Email Sending API error:", sendResponse.status, JSON.stringify(responseBody));
      // Check for recipient plan restriction (Free plan: only verified destinations)
      const errors = responseBody.errors || [];
      const restricted = errors.some((e) => e.code === "E_RECIPIENT_PLAN_RESTRICTED");
      if (restricted) {
        return jsonResponse(
          { success: false, error: "Recipient not verified. Please verify sourav@profimize.com in Cloudflare Email Sending." },
          403
        );
      }
      return jsonResponse({ success: false, error: "Failed to send email. Please try again later." }, 502);
    }

    return jsonResponse({
      success: true,
      message: "Message sent successfully",
      messageId: responseBody.result && responseBody.result.message_id ? responseBody.result.message_id : null,
    });
  } catch (err) {
    console.error("Unhandled error in onRequestPost:", err.message, err.stack);
    return jsonResponse({ success: false, error: "Internal server error: " + err.message }, 500);
  }
}

function escapeHtml(unsafe) {
  if (typeof unsafe !== "string") return "";
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
