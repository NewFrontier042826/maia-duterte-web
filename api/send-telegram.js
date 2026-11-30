module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = process.env;
  if (!token || !chatId) return res.status(500).json({ ok: false, error: 'Server not configured' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};
  if (body.website) return res.status(200).json({ ok: true }); // honeypot

  const email = String(body.email || '').trim();
  if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ ok: false, error: 'Valid email required' });

  // verify mailbox exists
  try {
    const check = await fetch(`https://api.eva.pingutil.com/email?email=${encodeURIComponent(email)}`, { signal: AbortSignal.timeout(5000) });
    if (check.ok) {
      const ev = await check.json();
      // deliverable=false means the mailbox doesn't exist
      if (ev && ev.data && ev.data.deliverable === false)
        return res.status(400).json({ ok: false, error: 'Email address does not exist' });
    }
  } catch { /* if validation times out, let it through */ }

  const text = `🌸 New join request — Maia Website\n\nEmail: ${email}`;

  try {
    const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!tg.ok) return res.status(502).json({ ok: false, error: 'Delivery failed' });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ ok: false, error: 'Delivery failed' });
  }
};
