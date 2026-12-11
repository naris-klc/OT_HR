import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { ROSTER_FIELDS, onRoster, rosterAccess, rosterRow } from '../lib/roster.js';

/**
 * รายชื่อพนักงานที่ Primus CFO ดึง (GET /api/integrations/roster)
 *
 * สิ่งที่ต้องไม่พัง: ปิดอยู่จนกว่าจะตั้ง key · ไม่ตอบผ่าน Cloudflare · ไม่ส่ง
 * ข้อมูลส่วนตัวเกินที่ CFO ใช้ · ไม่ส่งบัญชีระบบที่ไม่ใช่พนักงาน
 *
 * Run with: npm test
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'k'.repeat(40);
const headers = (h) => new Headers(h);

test('ไม่ได้ตั้ง key — ตอบ 404 เหมือนไม่มี route', () => {
  const r = rosterAccess(headers({ authorization: `Bearer ${KEY}` }), undefined);
  assert.deepEqual([r.ok, r.status], [false, 404]);
});

test('มาทาง Cloudflare — 404 แม้ key ถูก', () => {
  for (const h of [{ 'cf-connecting-ip': '1.2.3.4' }, { 'cf-ray': 'abc-BKK' }]) {
    const r = rosterAccess(headers({ ...h, authorization: `Bearer ${KEY}` }), KEY);
    assert.deepEqual([r.ok, r.status], [false, 404]);
  }
});

test('ไม่มี key หรือ key ผิด — 401', () => {
  for (const auth of [undefined, '', `Bearer `, `Bearer ${KEY}x`, KEY, `Basic ${KEY}`]) {
    const r = rosterAccess(headers(auth === undefined ? {} : { authorization: auth }), KEY);
    assert.deepEqual([r.ok, r.status], [false, 401], String(auth));
  }
});

test('key ถูก จาก LAN — ผ่าน', () => {
  assert.equal(rosterAccess(headers({ authorization: `Bearer ${KEY}` }), KEY).ok, true);
});

test('อ่านเฉพาะฟิลด์ที่ CFO ใช้ — ไม่มีรหัสผ่าน วันเกิด อีเมล บทบาท', () => {
  const fields = ROSTER_FIELDS.split(/\s+/);
  assert.deepEqual(fields.sort(), ['active', 'code', 'company', 'department', 'name', 'updatedAt']);
});

test('แถวที่ส่ง — แผนกเป็นรหัสกับชื่อไทย · ไม่มีฟิลด์อื่นหลุดออกไป', () => {
  const row = rosterRow({
    code: 'PM0123', name: 'สมชาย ใจดี', company: 'primus', active: true,
    updatedAt: new Date('2026-12-10T02:00:00Z'), birthDate: '1990-01-01', email: 'x@y',
    department: { code: 'SALES', name: 'Sales', nameTh: 'ฝ่ายขาย', manager: 'id' },
  });
  assert.deepEqual(row, {
    code: 'PM0123', name: 'สมชาย ใจดี', company: 'primus', active: true,
    updatedAt: '2026-12-10T02:00:00.000Z',
    department: { code: 'SALES', name: 'Sales', nameTh: 'ฝ่ายขาย' },
  });
});

test('แถวที่ส่ง — ไม่มีชื่อไทยใช้ชื่ออังกฤษ · แผนกที่ populate ไม่ได้เป็น null · ปิดใช้งานเป็น false', () => {
  assert.equal(rosterRow({ code: 'THT0001', name: 'ก', department: { code: 'IT', name: 'IT' } }).department.nameTh, 'IT');
  assert.equal(rosterRow({ code: 'THT0001', name: 'ก', department: null }).department, null);
  assert.equal(rosterRow({ code: 'THT0001', name: 'ก', active: false }).active, false);
});

test('บัญชีระบบไม่ถูกส่ง — เฉพาะรหัสที่ขึ้นต้นตามบริษัท', () => {
  assert.equal(onRoster({ code: 'PM0123' }), true);
  assert.equal(onRoster({ code: 'THT0456' }), true);
  assert.equal(onRoster({ code: 'HR-001' }), false);
  assert.equal(onRoster({ code: 'ADMIN' }), false);
});

test('route ใช้ด่านของ lib/roster.js และไม่ส่ง no-store หาย', () => {
  const src = readFileSync(join(ROOT, 'app/api/integrations/roster/route.js'), 'utf8');
  assert.match(src, /rosterAccess\(req\.headers, process\.env\.CFO_ROSTER_KEY\)/);
  assert.match(src, /filter\(onRoster\)/);
  assert.match(src, /no-store/);
  assert.doesNotMatch(src, /passwordHash|birthDate/);
});
