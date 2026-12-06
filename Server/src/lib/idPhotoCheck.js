/**
 * AI check that a guest's ID photo really shows an identity document (ID card, passport, driving licence,
 * residence permit). Uses Claude Haiku 5.5 with the server's ANTHROPIC_API_KEY.
 *
 * Fail-open by design: no key, an unsupported or very large file, a timeout, an API error or a refusal all return
 * { checked: false } and the booking goes ahead; staff still review every ID photo. Only a clear "not an ID"
 * answer blocks the photo. The model is told not to read out personal details, and nothing it returns is stored.
 */
const MODEL = 'claude-haiku-5-5';
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
// The API takes images up to 5 MB; base64 adds a third, so stay well under.
const MAX_BYTES = 3.7 * 1024 * 1024;
const NOT_ID_MESSAGE = "This doesn't look like an ID or passport. Please upload another photo.";

const KINDS = ['national_id', 'passport', 'driving_licence', 'residence_permit', 'other_id', 'not_id'];
const SCHEMA = {
  type: 'object',
  properties: {
    is_id: { type: 'boolean' },
    kind: { type: 'string', enum: KINDS },
  },
  required: ['is_id', 'kind'],
  additionalProperties: false,
};

const SYSTEM = [
  'You check photos that guests upload as proof of identity when booking a holiday rental.',
  'Decide whether the image shows an identity document: a national ID card (front or back), a passport (any page',
  'with the holder details), a driving licence, or a residence permit, from any country and in any language.',
  'It still counts if the photo is at an angle, slightly blurred, partly covered by fingers, a scan or a screenshot,',
  'as long as it is clearly an identity document. Anything else does not count: a selfie or a person without a',
  'document, a bank card, a receipt, a ticket, a blank or dark image, a screenshot of something else, a landscape.',
  'Do not read out, copy or describe any personal details. Answer only with the requested fields.',
].join(' ');

let client = null;
function anthropic() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 20_000 });
  }
  return client;
}

/** The content block for a file, or null when the check can't look at it. */
function fileBlock({ buffer, mimetype }) {
  if (!buffer || !buffer.length || buffer.length > MAX_BYTES) return null;
  const type = String(mimetype || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  const data = buffer.toString('base64');
  if (IMAGE_TYPES.has(type)) return { type: 'image', source: { type: 'base64', media_type: type, data } };
  if (type === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  return null;
}

/** Reads the model's JSON answer. Returns null when it isn't a usable answer. */
function readVerdict(message) {
  if (!message || message.stop_reason === 'refusal') return null;
  const text = (message.content || []).find((b) => b.type === 'text')?.text;
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed.is_id !== 'boolean' || !KINDS.includes(parsed.kind)) return null;
    return { isId: parsed.is_id && parsed.kind !== 'not_id', kind: parsed.kind };
  } catch {
    return null;
  }
}

/**
 * @param {{ buffer: Buffer, mimetype: string }} file
 * @returns {Promise<{ checked: boolean, isId: boolean | null, kind?: string }>}
 */
async function checkIdPhoto(file, { api = anthropic() } = {}) {
  const block = fileBlock(file || {});
  if (!api || !block) return { checked: false, isId: null };
  try {
    const message = await api.messages.create({
      model: MODEL,
      max_tokens: 200,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: [block, { type: 'text', text: 'Is this an identity document?' }] }],
    });
    const verdict = readVerdict(message);
    if (!verdict) return { checked: false, isId: null };
    return { checked: true, ...verdict };
  } catch (err) {
    console.warn('[id-check] skipped:', err?.status || '', err?.message || err);
    return { checked: false, isId: null };
  }
}

/** Checks several files; returns true when any is clearly not an ID. Fail-open per file. */
async function anyNotId(files) {
  const results = await Promise.all((files || []).map((f) => checkIdPhoto(f)));
  return results.some((r) => r.checked && r.isId === false);
}

module.exports = { checkIdPhoto, anyNotId, readVerdict, fileBlock, NOT_ID_MESSAGE, MODEL };
