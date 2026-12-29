// POST /api/extract  { filename, mediaType, data (base64) }
// Reads one trucking document with an AI model on Vercel AI Gateway and returns structured fields.
// Nothing is stored: the file lives only in memory for this request.
import { generateObject } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { z } from 'zod';

const MODEL = process.env.EXTRACT_MODEL || 'google/gemini-3.5-flash-lite';
// Uses a Google AI Studio key when one is set; otherwise Vercel AI Gateway (no key needed on Vercel).
const google = process.env.GEMINI_API_KEY ? createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
const model = () => (google ? google(MODEL.replace(/^google\//, '')) : MODEL);
globalThis.AI_SDK_LOG_WARNINGS = false;
const MAX_BYTES = 3 * 1024 * 1024;          // 3 MB per document
const PER_IP_PER_HOUR = 40;                 // documents per visitor per hour
const DAILY_CAP = Number(process.env.DAILY_CAP || 600); // documents per instance per day
const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

const hits = new Map();
let day = '', dayCount = 0;

function limited(ip) {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; }
  if (dayCount >= DAILY_CAP) return 'The demo has reached its daily limit. Please try again tomorrow.';
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  if (list.length >= PER_IP_PER_HOUR) return 'Too many documents from this connection. Please wait a little and try again.';
  list.push(now); hits.set(ip, list); dayCount++;
  if (hits.size > 5000) hits.clear();
  return null;
}

const num = z.number().nullable();
const str = z.string().nullable();
const Schema = z.object({
  doc_type: z.enum(['rate_confirmation', 'bill_of_lading', 'proof_of_delivery', 'lumper_receipt', 'other'])
    .describe('rate_confirmation: broker load tender with rate and terms. bill_of_lading: shipping document from the shipper. proof_of_delivery: delivery receipt signed (or not) by the receiver. lumper_receipt: receipt for paid unloading (lumper) service.'),
  load_number: str.describe('Load, order or reference number as printed, e.g. LF-3101'),
  broker: str, carrier: str, shipper: str, consignee: str,
  pickup_date: str.describe('YYYY-MM-DD'),
  delivery_date: str.describe('YYYY-MM-DD'),
  linehaul_rate: num.describe('Agreed linehaul amount in USD (rate confirmation)'),
  detention_rate_per_hour: num.describe('Detention rate per hour in USD if the rate confirmation allows detention'),
  detention_free_hours: num.describe('Free hours before detention starts'),
  lumper_reimbursable: z.boolean().nullable().describe('Rate confirmation says lumper fees are reimbursed (usually with a receipt)'),
  pieces_shipped: num.describe('Pallets or pieces shipped (bill of lading)'),
  pieces_received: num.describe('Pallets or pieces received (proof of delivery)'),
  weight_lbs: num,
  time_in: str.describe('Arrival or check-in time at the receiver, 24h HH:MM'),
  time_out: str.describe('Departure or check-out time at the receiver, 24h HH:MM'),
  receiver_signature_present: z.boolean().nullable().describe('true only if a handwritten signature mark is visible in the receiver signature area; false if the signature area is blank'),
  receiver_name: str,
  exceptions: str.describe('Any shortage, damage, refusal or other exception written on the document, verbatim. null if none.'),
  lumper_paid_noted: num.describe('Amount the document says was paid for lumper/unloading, if mentioned'),
  receipt_amount: num.describe('Total on a lumper receipt'),
  receipt_vendor: str,
  unclear_fields: z.array(z.string()).describe('Names of fields that were hard to read or ambiguous'),
});

const PROMPT = `You read freight paperwork for a small trucking company's billing desk.
Identify the document type and extract the fields. Rules:
- Copy values exactly as printed. Never guess: use null when a value is not on the document.
- Amounts as plain numbers in USD (no $ or commas). Dates as YYYY-MM-DD. Times as 24h HH:MM.
- receiver_signature_present: look at the receiver signature area only. A printed name alone is not a signature.
- exceptions: copy any shortage, damage or OS&D note word for word.
- List in unclear_fields any field you were unsure about.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const block = limited(ip);
  if (block) return res.status(429).json({ error: block });

  const { filename = 'document', mediaType, data } = req.body || {};
  if (!TYPES.includes(mediaType) || typeof data !== 'string') {
    return res.status(400).json({ error: 'Send a PDF, PNG, JPEG or WEBP file.' });
  }
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    return res.status(413).json({ error: 'Each file must be under 3 MB.' });
  }

  const started = Date.now();
  try {
    const { object, usage } = await generateObject({
      model: model(),
      schema: Schema,
      temperature: 0,
      messages: [{ role: 'user', content: [
        { type: 'file', data: bytes, mediaType, filename: String(filename).slice(0, 80) },
        { type: 'text', text: PROMPT },
      ] }],
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ filename, fields: object, model: MODEL, ms: Date.now() - started, tokens: usage?.totalTokens ?? null });
  } catch (err) {
    console.error('extract failed', err?.message);
    const msg = /budget|credit|quota|insufficient|card|exhausted|429/i.test(err?.message || '')
      ? 'The demo has used its AI allowance for now. Please try again later.'
      : 'The AI could not read this document. Please try another file.';
    return res.status(502).json({ error: msg });
  }
}
