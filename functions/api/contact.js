// Cloudflare Pages Function: /api/contact
// Test: access env vars

export async function onRequestPost(context) {
  try {
    const { request, env } = context;
    const apiToken = env.CF_API_TOKEN;
    const accountId = env.CF_ACCOUNT_ID;
    return new Response(JSON.stringify({
      success: true,
      hasApiToken: !!apiToken,
      hasAccountId: !!accountId,
      accountIdPrefix: accountId ? accountId.substring(0, 8) : null,
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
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
