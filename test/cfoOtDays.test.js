import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { OT_DAYS_FIELDS, buildOtDays } from '../lib/otDays.js';

/**
 * OT ของเดือนที่ Primus CFO ดึง (GET /api/integrations/ot-days)
 *
 * สิ่งที่ต้องไม่พัง: นับเฉพาะใบที่อนุมัติ ใบซ้ำของ session เดียวกันนับครั้งเดียว ·
 * วันหยุดเป็นรายวัน วันปกติเป็นยอดเดียว · เฉพาะวันในเดือน · ไม่ส่งชื่อ ไม่ส่งบัญชีระบบ
 *
 * Run with: npm test
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PERIOD = '2026-11';

let seq = 0;
function entry(code, workDate, segments, extra = {}) {
  seq += 1;
  return {
    _id: `id${String(seq).padStart(4, '0')}`,
    employee: { _id: `emp-${code}`, code, name: 'ชื่อสมมติ' },
    workDate,
    startTime: extra.startTime || '17:00',
    endTime: extra.endTime || '20:00',
    status: extra.status || 'approved',
    createdAt: extra.createdAt || new Date(`2026-11-01T00:00:${String(seq % 60).padStart(2, '0')}Z`),
    segments: segments.map(([date, dayType, minutes, dayReason = null]) => ({
      date, dayType, dayReason, minutes, hours: minutes / 60,
    })),
  };
}

test('วันปกติรวมเป็นยอดเดียว · วันหยุดเป็นรายวัน วันเดียวกันรวมชั่วโมง', () => {
  const rows = buildOtDays([
    entry('PM0123', '2026-11-02', [['2026-11-02', 'workday', 120]]),
    entry('PM0123', '2026-11-03', [['2026-11-03', 'workday', 90]], { startTime: '18:00' }),
    entry('PM0123', '2026-11-07', [['2026-11-07', 'holiday', 480, 'weekend']], { startTime: '08:00', endTime: '17:00' }),
    entry('PM0123', '2026-11-07', [['2026-11-07', 'holiday', 120, 'weekend']], { startTime: '18:00', endTime: '20:00' }),
  ], PERIOD);
  assert.deepEqual(rows, [{
    code: 'PM0123',
    workdayOtHours: 3.5,
    dayOffWork: [{ date: '2026-11-07', hours: 10 }],
  }]);
});

test('เฉพาะใบที่อนุมัติแล้ว — รอหัวหน้า รอ HR ไม่อนุมัติ ยกเลิก ไม่นับ', () => {
  const rows = buildOtDays(['pending_mgr', 'pending_hr', 'rejected', 'cancelled'].map((status, i) =>
    entry('PM0123', `2026-11-0${i + 2}`, [[`2026-11-0${i + 2}`, 'workday', 60]], { status })), PERIOD);
  assert.deepEqual(rows, []);
});

test('ยื่น session เดียวกันสองครั้ง — นับใบล่าสุดใบเดียว', () => {
  const rows = buildOtDays([
    entry('PM0123', '2026-11-08', [['2026-11-08', 'holiday', 540]], {
      startTime: '08:00', endTime: '17:00', createdAt: new Date('2026-11-09T01:00:00Z'),
    }),
    entry('PM0123', '2026-11-08', [['2026-11-08', 'holiday', 480]], {
      startTime: '08:00', endTime: '17:00', createdAt: new Date('2026-11-10T01:00:00Z'),
    }),
  ], PERIOD);
  assert.deepEqual(rows[0].dayOffWork, [{ date: '2026-11-08', hours: 8 }]);
});

test('วันเกิดเป็นวันหยุดที่ส่งรายวัน — CFO เทียบกับปฏิทินของตัวเองต่อ', () => {
  const rows = buildOtDays([
    entry('THT0456', '2026-11-12', [['2026-11-12', 'holiday', 180, 'birthday']]),
  ], PERIOD);
  assert.deepEqual(rows, [{
    code: 'THT0456', workdayOtHours: 0, dayOffWork: [{ date: '2026-11-12', hours: 3 }],
  }]);
});

test('ส่วนที่ล้นไปเดือนถัดไปไม่ส่ง · คนที่เหลือศูนย์ไม่อยู่ในคำตอบ', () => {
  const rows = buildOtDays([
    entry('PM0123', '2026-11-30', [['2026-11-30', 'workday', 180], ['2026-12-01', 'workday', 120]], {
      startTime: '21:00', endTime: '02:00',
    }),
    entry('PM0200', '2026-11-30', [['2026-12-01', 'holiday', 60], ['2026-11-30', 'workday', 0]]),
  ], PERIOD);
  assert.deepEqual(rows, [{ code: 'PM0123', workdayOtHours: 3, dayOffWork: [] }]);
});

test('ไม่ส่งชื่อและบัญชีระบบ · เรียงตามรหัส', () => {
  const rows = buildOtDays([
    entry('THT0456', '2026-11-02', [['2026-11-02', 'workday', 60]]),
    entry('HR-001', '2026-11-02', [['2026-11-02', 'workday', 60]]),
    entry('PM0123', '2026-11-02', [['2026-11-02', 'workday', 60]]),
  ], PERIOD);
  assert.deepEqual(rows.map((r) => r.code), ['PM0123', 'THT0456']);
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ['code', 'dayOffWork', 'workdayOtHours']);
});

test('อ่านเฉพาะฟิลด์ที่ใช้ — ไม่มีรายละเอียดงานหรือประวัติ', () => {
  assert.deepEqual(OT_DAYS_FIELDS.split(/\s+/).sort(),
    ['createdAt', 'employee', 'endTime', 'segments', 'startTime', 'status', 'workDate']);
});

test('route ใช้ด่านของ roster · ตรวจ period · นับเฉพาะใบอนุมัติ · no-store', () => {
  const src = readFileSync(join(ROOT, 'app/api/integrations/ot-days/route.js'), 'utf8');
  assert.match(src, /rosterAccess\(req\.headers, process\.env\.CFO_ROSTER_KEY\)/);
  assert.match(src, /PERIOD_RE\.test\(period\)/);
  assert.match(src, /status: 'approved'/);
  assert.match(src, /populate\('employee', 'code'\)/);
  assert.match(src, /no-store/);
});
