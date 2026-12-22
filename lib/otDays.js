import { latestPerSession } from './reports.js';
import { onRoster } from './roster.js';
import { DAY_TYPES, minutesToHours } from '../src/lib/otEngine.js';
import { compareCodes } from '../src/lib/employeeCode.js';

/**
 * OT ของเดือนที่ส่งให้ Primus CFO — ชั่วโมง OT วันปกติของแต่ละคนเป็นตัวเลขเดียว
 * และวันหยุดที่มาทำงานเป็นรายวัน
 *
 * ทำไมมี: CFO นับวันมาทำงานของพนักงานเพื่อคิดการเดินทางมาทำงาน — วันทำงานใน
 * ปฏิทิน บวกวันหยุดที่มาทำ OT (ผู้ใช้ตัดสิน 2026-12-22) · CFO ดึงตอนเปิดฟอร์ม
 * ของเดือน และเมื่อกด ดึงใหม่
 *
 * - เฉพาะใบที่อนุมัติแล้ว และใบล่าสุดของแต่ละ session (`latestPerSession`) —
 *   ชั่วโมงชุดเดียวกับ สรุป OT ส่งบัญชี
 * - ช่วงที่ `dayType` เป็น holiday ทุกเหตุผล (เสาร์-อาทิตย์ วันหยุดบริษัท วันเกิด)
 *   ส่งเป็นรายวัน · CFO เทียบกับปฏิทินของตัวเองอีกชั้น วันเกิดที่ตรงกับวันทำงาน
 *   จึงไปรวมเป็น OT วันปกติ ส่วนวันเกิดที่ตรงวันเสาร์เป็นวันหยุดที่มาทำงาน
 * - เฉพาะช่วงที่อยู่ในเดือนนั้น — ส่วนหลังเที่ยงคืนของวันสุดท้ายที่ล้นไปเดือนถัดไป
 *   ไม่ถูกส่ง CFO นับวันของเดือนเดียว
 * - ไม่ส่งชื่อ — CFO มีชื่อจากรายชื่อ (`/api/integrations/roster`) อยู่แล้ว ·
 *   ไม่ส่งบัญชีระบบที่ไม่ใช่คนในทะเบียน (`onRoster`)
 */

/** ฟิลด์ที่อ่านจาก OtEntry — เท่าที่ `latestPerSession` และการรวมชั่วโมงใช้ */
export const OT_DAYS_FIELDS = 'employee workDate startTime endTime status segments createdAt';

/**
 * @param {object[]} entries  OtEntry ของเดือน (lean) ที่ populate `employee` เป็น `code`
 * @param {string} period     'YYYY-MM'
 * @returns {{code: string, workdayOtHours: number, dayOffWork: {date: string, hours: number}[]}[]}
 */
export function buildOtDays(entries, period) {
  const { shown } = latestPerSession(entries.filter((e) => e.status === 'approved'));
  const people = new Map();
  for (const entry of shown) {
    const code = entry.employee?.code;
    if (!onRoster({ code })) continue;
    let person = people.get(code);
    if (!person) {
      person = { workday: 0, days: new Map() };
      people.set(code, person);
    }
    for (const segment of entry.segments || []) {
      const minutes = Number(segment.minutes) || 0;
      if (minutes <= 0) continue;
      if (typeof segment.date !== 'string' || !segment.date.startsWith(`${period}-`)) continue;
      if (segment.dayType === DAY_TYPES.HOLIDAY) {
        person.days.set(segment.date, (person.days.get(segment.date) || 0) + minutes);
      } else {
        person.workday += minutes;
      }
    }
  }
  return [...people]
    .filter(([, person]) => person.workday > 0 || person.days.size > 0)
    .sort(([a], [b]) => compareCodes(a, b))
    .map(([code, person]) => ({
      code,
      workdayOtHours: minutesToHours(person.workday),
      dayOffWork: [...person.days]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([date, minutes]) => ({ date, hours: minutesToHours(minutes) })),
    }));
}
