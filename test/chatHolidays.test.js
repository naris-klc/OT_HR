import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { integrationAccess } from '../lib/integrationAccess.js';

test('ปิดเมื่อไม่มีกุญแจ ไม่รับผ่าน tunnel และแยกกุญแจจาก CFO', () => {
  const headers = new Headers({ authorization: 'Bearer test-chat' });
  assert.equal(integrationAccess(headers).status, 404);
  assert.equal(integrationAccess(headers, 'test-cfo').status, 401);
  assert.equal(integrationAccess(headers, 'test-chat').ok, true);
  headers.set('cf-ray', 'test');
  assert.equal(integrationAccess(headers, 'test-chat').status, 404);
});

test('API วันหยุดส่งเฉพาะชื่อกับวันที่ อ่านอย่างเดียว', () => {
  const code = readFileSync(new URL('../app/api/integrations/holidays/route.js', import.meta.url), 'utf8');
  assert.match(code, /integrationAccess\(req.headers, process.env.PRIMUS_CHAT_HOLIDAYS_KEY\)/);
  assert.match(code, /Holiday.find\(\{\}, \{ _id: 0, date: 1, name: 1 \}\)/);
  assert.deepEqual(code.match(/export const \w+/g), ['export const GET']);
});
