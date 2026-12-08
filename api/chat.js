/** Vercel 对话接口。 */
import chat from '../lib/chat.cjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: '请使用 POST' });
  }

  const body = req.body;
  const serialized = typeof body === 'string' ? body : JSON.stringify(body ?? null);
  if (Buffer.byteLength(serialized) > chat.MAX_BODY_BYTES) {
    return res.status(413).json({ error: '消息过长' });
  }

  let data = body;
  if (typeof body === 'string') {
    try { data = JSON.parse(body); } catch {
      return res.status(400).json({ error: '请求 JSON 无效' });
    }
  }

  const result = await chat.getChatResponse(data);
  return res.status(result.status).json(result.body);
}
