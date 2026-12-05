const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOT_TOKEN_RE = /^\d+:[A-Za-z0-9_-]{20,}$/;
const CHAT_ID_RE = /^(?:-?\d+|@[A-Za-z0-9_]{5,})$/;

function normalizeToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^https?:\/\/api\.telegram\.org\//i, '')
    .replace(/^bot/i, '')
    .replace(/\/.*$/, '')
    .trim();
}

function normalizeChatId(raw) {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

function parseBody(rawBody) {
  if (!rawBody) return {};
  if (Buffer.isBuffer(rawBody)) {
    try { return JSON.parse(rawBody.toString('utf8')); } catch { return {}; }
  }
  if (typeof rawBody === 'string') {
    try { return JSON.parse(rawBody); } catch { return {}; }
  }
  if (typeof rawBody === 'object') return rawBody;
  return {};
}

const APP_NAME = "Maia Duterte's Organic Chatting App";
const DOWNLOAD_URL = 'https://play.google.com/apps/testing/com.organicencounter';
const DOWNLOAD_DELAY_HOURS = 5;

function wrapHtml(paragraphs) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111">${paragraphs
    .map(p => `<p style="margin:0 0 14px">${p}</p>`)
    .join('')}</div>`;
}

// Sent right away ("Please check your Gmail now.")
function confirmationEmail() {
  const lines = [
    `Due to increase demand, come back here in Gmail after ${DOWNLOAD_DELAY_HOURS} hours while we setup your account with Maia's Organic Chatting App.`,
    'Make sure to open the link using the exact same Google account you submitted.',
    "If you don't see it in your Primary inbox, check your Promotions, Updates, or Spam folder."
  ];
  return {
    subject: `${APP_NAME} - Setting Up Your Account`,
    text: lines.join('\n\n'),
    html: wrapHtml(lines)
  };
}

// Sent DOWNLOAD_DELAY_HOURS after the Download button is tapped
function downloadEmail() {
  const note =
    'Please open the link using the exact same Google account you submitted. If it shows "App not available" right away, wait a few minutes and refresh the page using that same Google account.';
  return {
    subject: `${APP_NAME} Download Link`,
    text: ['Hi there daddy,', 'Here is the download link for my Organic Chatting App:', DOWNLOAD_URL, note].join('\n\n'),
    html: wrapHtml([
      'Hi there daddy,',
      'Here is the download link for my Organic Chatting App:',
      `<a href="${DOWNLOAD_URL}" style="color:#1a73e8">${DOWNLOAD_URL}</a>`,
      note.replace(/"/g, '&quot;')
    ])
  };
}

// Sends via Resend (https://resend.com/docs/api-reference/emails/send-email).
// Skipped when RESEND_API_KEY / EMAIL_FROM are not set, so the form keeps working.
async function sendEmail({ to, subject, text, html, scheduledAt, idempotencyKey }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || '').trim();
  if (!apiKey || !from) return { ok: false, skipped: true };

  const payload = { from, to: [to], subject, text, html };
  if (scheduledAt) payload.scheduled_at = scheduledAt;

  const opts = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey
    },
    body: JSON.stringify(payload)
  };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    opts.signal = AbortSignal.timeout(10000);
  }

  try {
    const r = await fetch('https://api.resend.com/emails', opts);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Resend error:', { status: r.status, detail: d.message || d.name });
      return { ok: false };
    }
    return { ok: true };
  } catch (err) {
    console.error('Resend request failed:', err && err.message ? err.message : err);
    return { ok: false };
  }
}

async function sendUserEmails(email) {
  const key = email.toLowerCase();
  const sendAt = new Date(Date.now() + DOWNLOAD_DELAY_HOURS * 60 * 60 * 1000).toISOString();
  // Idempotency keys stop repeat taps (within 24h) from sending duplicate emails.
  const [confirm, download] = await Promise.all([
    sendEmail({ to: email, ...confirmationEmail(), idempotencyKey: `confirm/${key}` }),
    sendEmail({ to: email, ...downloadEmail(), scheduledAt: sendAt, idempotencyKey: `download/${key}` })
  ]);
  if (confirm.skipped) console.warn('Email not configured (RESEND_API_KEY / EMAIL_FROM); skipped user emails');
  return { confirm: confirm.ok, download: download.ok };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const token = normalizeToken(process.env.TELEGRAM_BOT_TOKEN);
  const chatId = normalizeChatId(process.env.TELEGRAM_CHAT_ID);

  if (!token || !chatId) {
    console.error('Telegram config missing:', { hasToken: Boolean(token), hasChatId: Boolean(chatId) });
    return res.status(500).json({ ok: false, error: 'Server not configured' });
  }

  if (!BOT_TOKEN_RE.test(token)) {
    console.error('Invalid TELEGRAM_BOT_TOKEN format (expected "<bot_id>:<secret>" from @BotFather)');
    return res.status(500).json({
      ok: false,
      error: 'Server not configured',
      detail: 'Invalid TELEGRAM_BOT_TOKEN format'
    });
  }

  if (!CHAT_ID_RE.test(chatId)) {
    console.error('Invalid TELEGRAM_CHAT_ID format (expected numeric ID or @channelusername)');
    return res.status(500).json({
      ok: false,
      error: 'Server not configured',
      detail: 'Invalid TELEGRAM_CHAT_ID format'
    });
  }

  const body = parseBody(req.body);
  if (body.website) return res.status(200).json({ ok: true }); // honeypot

  const email = String(body.email || '').trim();
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    return res.status(400).json({ ok: false, error: 'Valid email required' });
  }

  const text = `🌸 New join request — Maia Website\n\nEmail: ${email}`;

  try {
    const fetchOpts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      fetchOpts.signal = AbortSignal.timeout(10000);
    }

    const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, fetchOpts);
    const tgData = await tg.json().catch(() => ({}));

    if (!tg.ok || !tgData.ok) {
      const detail = tgData.description || `HTTP ${tg.status}`;
      console.error('Telegram API error:', { status: tg.status, errorCode: tgData.error_code, detail });
      return res.status(502).json({ ok: false, error: 'Delivery failed', detail });
    }

    const emailed = await sendUserEmails(email);
    return res.status(200).json({ ok: true, emailed });
  } catch (err) {
    console.error('Telegram request failed:', err && err.message ? err.message : err);
    return res.status(502).json({ ok: false, error: 'Delivery failed' });
  }
};
