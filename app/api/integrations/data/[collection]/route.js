import { route, json, fail } from '@/lib/http.js';
import { rosterAccess } from '@/lib/roster.js';
import { modelOf, parseDataQuery } from '@/lib/integrationData.js';

/**
 * GET /api/integrations/data/<ชื่อ> — แถวตามที่เก็บ ทีละหน้า
 *
 * ด่านเดียวกับ `/api/integrations/roster` (`rosterAccess`, key `CFO_ROSTER_KEY`,
 * ไม่ตอบทาง Cloudflare) · พารามิเตอร์และสิ่งที่ไม่ส่งอยู่ที่ lib/integrationData.js
 *
 * `next` เป็น null เมื่อหมดจริง — อ่านเกินมาหนึ่งแถวเพื่อให้รู้
 */
export const GET = route(async (req, { params }) => {
  const access = rosterAccess(req.headers, process.env.CFO_ROSTER_KEY);
  if (!access.ok) return fail(access.error, access.status);

  const Model = modelOf(params.collection);
  if (!Model) return fail('ไม่พบ collection นี้', 404);
  const asked = parseDataQuery(params.collection, new URL(req.url).searchParams);
  if (!asked.ok) return fail(asked.error, asked.status);

  const found = await Model.find(asked.filter, asked.projection)
    .sort({ _id: 1 })
    .limit(asked.limit + 1)
    .lean();
  const rows = found.slice(0, asked.limit);

  const res = json({
    collection: params.collection,
    count: rows.length,
    next: found.length > rows.length ? String(rows.at(-1)._id) : null,
    rows,
  });
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  return res;
});
