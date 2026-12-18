// Cloudflare Pages Function: /api/contact
// Test: call Email Sending API

export async function onRequestPost(context) {
  try {
    const { request, env } = context;
    const apiToken = env.CF_API_TOKEN;
    const accountId = env.CF_ACCOUNT_ID;

    if (!apiToken || !accountId) {
      return new Response(JSON.stringify({ success: false, error: "Server misconfigured" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const sendUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`;
    const payload = {
      to: "sourav@profimize.com",
      from: "website@profimize.com",
      subject: "Test Email",
      text: "This is a test email from the contact form function.",
      html: "<p>This is a test email from the contact form function.</p>",
      reply_to: "test@example.com",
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
      return new Response(JSON.stringify({ success: false, error: "Fetch failed: " + String(err.message) }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      });
    }

    const responseBody = await sendResponse.json().catch(() => ({}));

    return new Response(JSON.stringify({
      success: sendResponse.ok && responseBody.success,
      status: sendResponse.status,
      body: responseBody,
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: String(err.message) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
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
