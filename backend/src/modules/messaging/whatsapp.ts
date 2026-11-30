// Pure helpers for the Meta WhatsApp Cloud API. A business may only open a
// conversation with a template Meta has approved, so each message is sent as
// the template `morihix_<trigger>` with its values as {{1}}, {{2}}, ...

export const templateName = (trigger: string) => `morihix_${trigger.toLowerCase()}`;

/** Digits with country code, as the API wants. Bare 10-digit numbers are Indian. */
export function toWhatsappNumber(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

// Template values may not contain new lines, tabs or long runs of spaces.
const clean = (value: unknown) =>
  value == null || value === '' ? '-' : String(value).replace(/\s+/g, ' ').trim();

/** Values of the {{placeholders}} in `body`, in the order they appear. */
export function templateParams(body: string, vars: Record<string, unknown>): string[] {
  return [...body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => clean(vars[m[1]]));
}

export function templatePayload(to: string, name: string, language: string, params: string[]) {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name,
      language: { code: language },
      ...(params.length
        ? { components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: clean(text) })) }] }
        : {}),
    },
  };
}
