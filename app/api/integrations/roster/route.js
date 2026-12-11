import Employee from '@/src/models/Employee.js';
import '@/src/models/Department.js';
import { route, json, fail } from '@/lib/http.js';
import { ROSTER_FIELDS, onRoster, rosterAccess, rosterRow } from '@/lib/roster.js';

/**
 * GET /api/integrations/roster — รายชื่อพนักงานให้ Primus CFO ดึง
 *
 * ไม่ผ่าน `requireAuth` เพราะผู้เรียกเป็นเครื่อง ไม่ใช่คน · ใช้ key ใน
 * `CFO_ROSTER_KEY` แทน และตอบเฉพาะคำขอที่ไม่ได้มาทาง Cloudflare — ด่านทั้งหมด
 * และเหตุผลอยู่ที่ `rosterAccess` ใน lib/roster.js
 */
export const GET = route(async (req) => {
  const access = rosterAccess(req.headers, process.env.CFO_ROSTER_KEY);
  if (!access.ok) return fail(access.error, access.status);

  const employees = await Employee.find({}, ROSTER_FIELDS)
    .populate('department', 'code name nameTh')
    .sort({ code: 1 })
    .lean();

  const res = json({
    generatedAt: new Date().toISOString(),
    employees: employees.filter(onRoster).map(rosterRow),
  });
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  return res;
});
