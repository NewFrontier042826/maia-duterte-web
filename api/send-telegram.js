const MAX = 750;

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
  const message = String((body && body.message) || '').trim();
  if (body && body.website) return res.status(200).json({ ok: true }); // honeypot
  if (!message) return res.status(400).json({ ok: false, error: 'Message required' });
  if (message.length > MAX) return res.status(400).json({ ok: false, error: `Max ${MAX} characters` });

  const phone = String((body && body.phone) || '').trim();
  const email = String((body && body.email) || '').trim();
  if (!phone && !email) return res.status(400).json({ ok: false, error: 'Contact number or email required' });
  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return res.status(400).json({ ok: false, error: 'Invalid contact number' });
  if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ ok: false, error: 'Invalid email' });

  const text = `New message (Maia Duterte):\n\n${message}\n\nContact number: ${phone || '—'}\nEmail: ${email || '—'}`;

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
