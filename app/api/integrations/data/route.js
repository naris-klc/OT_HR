import { route, json, fail } from '@/lib/http.js';
import { rosterAccess } from '@/lib/roster.js';
import {
  COLLECTIONS, DEFAULT_LIMIT, MAX_LIMIT, fieldsOf, readableRows,
} from '@/lib/integrationData.js';

/**
 * GET /api/integrations/data — มี collection อะไรให้อ่านบ้าง กี่แถว ฟิลด์อะไร
 *
 * ด่านเดียวกับ `/api/integrations/roster` (`rosterAccess`, key `CFO_ROSTER_KEY`,
 * ไม่ตอบทาง Cloudflare) · ตัวแถวอยู่ที่ `/api/integrations/data/<ชื่อ>`
 */
export const GET = route(async (req) => {
  const access = rosterAccess(req.headers, process.env.CFO_ROSTER_KEY);
  if (!access.ok) return fail(access.error, access.status);

  const collections = await Promise.all(Object.entries(COLLECTIONS).map(async ([name, Model]) => ({
    name,
    model: Model.modelName,
    count: await Model.countDocuments(readableRows(name)),
    fields: fieldsOf(name),
  })));

  const res = json({
    generatedAt: new Date().toISOString(),
    defaultLimit: DEFAULT_LIMIT,
    maxLimit: MAX_LIMIT,
    collections,
  });
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  return res;
});
