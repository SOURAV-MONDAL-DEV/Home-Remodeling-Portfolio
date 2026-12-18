// Cloudflare Pages Function: /api/contact
// Handles contact form submissions and sends email via Cloudflare Email Sending REST API.
// All secrets are server-side (environment variables / Pages secrets). Nothing secret is in frontend code.

const FROM_EMAIL = "website@profimize.com";
const TO_EMAIL = "sourav@profimize.com";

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

    const apiToken = env.CF_API_TOKEN;
    const accountId = env.CF_ACCOUNT_ID;

    if (!apiToken || !accountId) {
      return jsonResponse({ success: false, error: "Server misconfigured" }, 500);
    }

    // Parse body
    let body;
    try {
      body = await request.json();
    } catch (err) {
      return jsonResponse({ success: false, error: "Invalid request body" }, 400);
    }

    const { name, email, message } = body || {};

    // Basic validation
    if (!name || !email || !message) {
      return jsonResponse({ success: false, error: "All fields are required" }, 400);
    }

    // Send via Cloudflare Email Sending REST API
    const sendUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`;
    const payload = {
      to: TO_EMAIL,
      from: FROM_EMAIL,
      subject: "New Portfolio Website Contact Message",
      text: `Name: ${name}\nEmail: ${email}\nMessage:\n${message}\n\nReply-To: ${email}`,
      html: `<p><strong>Name:</strong> ${name}</p><p><strong>Email:</strong> ${email}</p><p><strong>Message:</strong> ${message}</p>`,
      reply_to: email,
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
      return jsonResponse({ success: false, error: "Failed to send email" }, 502);
    }

    const responseBody = await sendResponse.json().catch(() => ({}));

    if (!sendResponse.ok || !responseBody.success) {
      return jsonResponse({ success: false, error: "Failed to send email" }, 502);
    }

    return jsonResponse({
      success: true,
      message: "Message sent successfully",
      messageId: responseBody.result && responseBody.result.message_id ? responseBody.result.message_id : null,
    });
  } catch (err) {
    return jsonResponse({ success: false, error: "Internal error: " + String(err.message) }, 500);
  }
}
