/* Vercel 서버 함수: 토스 결제 승인. 시크릿 키는 Vercel 환경변수 TOSS_SECRET_KEY로만 읽습니다. */
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'method not allowed' });
  const secret = process.env.TOSS_SECRET_KEY;
  if (!secret) return res.status(500).json({ ok: false, message: 'server key missing' });
  const { paymentKey, orderId, amount } = req.body || {};
  if (!paymentKey || !orderId || !Number.isInteger(amount)) return res.status(400).json({ ok: false, message: 'bad request' });
  const auth = Buffer.from(secret + ':').toString('base64');
  const r = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentKey, orderId, amount }),
  });
  const j = await r.json();
  if (!r.ok) return res.status(r.status).json({ ok: false, code: j.code || '', message: j.message || 'confirm failed' });
  return res.status(200).json({ ok: true, status: j.status });
};
