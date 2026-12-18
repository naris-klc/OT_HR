import Holiday from '@/src/models/Holiday.js';
import { route, json, fail } from '@/lib/http.js';
import { integrationAccess } from '@/lib/integrationAccess.js';

// อ่านทั้งปฏิทินในคำขอเดียว รวมวันหยุดข้ามปีและแถวเก่าที่ไม่มี year
export const GET = route(async (req) => {
  const access = integrationAccess(req.headers, process.env.PRIMUS_CHAT_HOLIDAYS_KEY);
  if (!access.ok) return fail(access.error, access.status);
  const holidays = await Holiday.find({}, { _id: 0, date: 1, name: 1 }).sort({ date: 1 }).lean();
  const res = json({ holidays });
  res.headers.set('Cache-Control', 'no-store');
  return res;
});
