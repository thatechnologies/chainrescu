// Vercel serverless function: receives contact-form submissions and emails them via Resend.
// The Resend API key is a secret, so it must only ever be read here (server-side),
// never exposed in the Vite client bundle.

const RESEND_ENDPOINT = "https://api.resend.com/emails";

type ApiRequest = {
  method?: string;
  body?: unknown;
};

type ApiResponse = {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
};

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseBody(body: unknown): Record<string, unknown> {
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return (body as Record<string, unknown>) ?? {};
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = process.env.CONTACT_TO_EMAIL?.trim();
  const from = process.env.RESEND_FROM?.trim() || "ChainRescue <onboarding@resend.dev>";

  if (!apiKey || !to) {
    return res.status(500).json({ success: false, message: "Email service is not configured." });
  }
  if (!isValidEmail(to)) {
    return res
      .status(500)
      .json({ success: false, message: "CONTACT_TO_EMAIL is not a valid address." });
  }

  const body = parseBody(req.body);
  const wallet = String(body.wallet ?? "").trim();
  const category = String(body.category ?? "").trim();
  const message = String(body.message ?? "").trim();

  if (!wallet || wallet.length > 50 || !category || message.length < 12 || message.length > 2000) {
    return res.status(400).json({ success: false, message: "Invalid submission." });
  }

  const html = `
    <h2 style="margin:0 0 12px">New support case</h2>
    <p><strong>Wallet:</strong> ${escapeHtml(wallet)}</p>
    <p><strong>Category:</strong> ${escapeHtml(category)}</p>
    <p><strong>Message:</strong></p>
    <p style="white-space:pre-wrap;margin:0">${escapeHtml(message)}</p>
  `;

  try {
    const resendResponse = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `New support case: ${category}`,
        html,
      }),
    });

    const result = (await resendResponse.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

    if (!resendResponse.ok) {
      return res.status(resendResponse.status).json({
        success: false,
        message: result.message || "Failed to send email.",
      });
    }

    return res.status(200).json({ success: true, message: "Email sent.", id: result.id });
  } catch {
    return res.status(502).json({ success: false, message: "Could not reach the email service." });
  }
}
