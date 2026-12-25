/**
 * One login code, sent on WhatsApp through Meta's Cloud API. Server only.
 *
 * The template must be approved in Meta's dashboard first: category
 * Authentication, language English (US), with a "Copy code" button. Meta
 * wants the code twice, once for the text and once for the button.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/copy-code-button-authentication-templates/
 *
 * An accepted message is not a delivered one: a number with no WhatsApp is
 * accepted too, and Meta says so later, to a webhook we don't have.
 */
export type WhatsAppResult = { ok: true } | { ok: false; /** Never holds the number or the code. */ why: string };

export async function sendWhatsAppCode(
  env: Record<string, string | undefined>,
  phone: string,
  code: string,
  transport: typeof fetch = fetch,
): Promise<WhatsAppResult> {
  const text = [{ type: "text", text: code }];
  try {
    const res = await transport(`https://graph.facebook.com/v25.0/${env.WHATSAPP_PHONE_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phone.replace(/\D/g, ""),
        type: "template",
        template: {
          name: env.WHATSAPP_TEMPLATE,
          language: { code: "en_US" },
          components: [
            { type: "body", parameters: text },
            { type: "button", sub_type: "url", index: "0", parameters: text },
          ],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    // The code only: Meta's sentence can quote the number back.
    const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    return { ok: false, why: `${res.status} ${Number(body?.error?.code) || "no code"}` };
  } catch (err) {
    return { ok: false, why: err instanceof Error ? err.name : "unreachable" };
  }
}
