import OtEntry from '@/src/models/OtEntry.js';
import '@/src/models/Employee.js';
import { route, json, fail, query } from '@/lib/http.js';
import { rosterAccess } from '@/lib/roster.js';
import { PERIOD_RE } from '@/lib/reports.js';
import { OT_DAYS_FIELDS, buildOtDays } from '@/lib/otDays.js';

/**
 * GET /api/integrations/ot-days?period=YYYY-MM — OT ของเดือนให้ Primus CFO ดึง
 *
 * ด่านเดียวกับ `/api/integrations/roster` (`rosterAccess`, key `CFO_ROSTER_KEY`,
 * ไม่ตอบทาง Cloudflare) · ใบที่นับและสิ่งที่ส่งอยู่ที่ `buildOtDays` ใน lib/otDays.js
 */
export const GET = route(async (req) => {
  const access = rosterAccess(req.headers, process.env.CFO_ROSTER_KEY);
  if (!access.ok) return fail(access.error, access.status);

  const period = String(query(req).period || '');
  if (!PERIOD_RE.test(period)) return fail('ต้องระบุ period เป็น YYYY-MM', 400);

  const entries = await OtEntry.find({ period, status: 'approved' }, OT_DAYS_FIELDS)
    .populate('employee', 'code')
    .lean();

  const res = json({
    period,
    generatedAt: new Date().toISOString(),
    employees: buildOtDays(entries, period),
  });
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  return res;
});
