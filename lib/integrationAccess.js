import { createHash, timingSafeEqual } from 'node:crypto';

export function integrationAccess(headers, key, message = 'ต้องใช้ key ของ Primus Chat') {
  if (!key) return { ok: false, status: 404, error: 'ไม่พบหน้าที่ต้องการ' };
  if (headers.get('cf-connecting-ip') || headers.get('cf-ray')) {
    return { ok: false, status: 404, error: 'ไม่พบหน้าที่ต้องการ' };
  }
  const header = headers.get('authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!given || !sameSecret(given, key)) {
    return { ok: false, status: 401, error: message };
  }
  return { ok: true };
}

function sameSecret(a, b) {
  const digest = (s) => createHash('sha256').update(String(s), 'utf8').digest();
  return timingSafeEqual(digest(a), digest(b));
}
