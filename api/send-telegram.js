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

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Telegram request failed:', err && err.message ? err.message : err);
    return res.status(502).json({ ok: false, error: 'Delivery failed' });
  }
};
