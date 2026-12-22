import AccessLog from '../src/models/AccessLog.js';
import ApprovalDelegation from '../src/models/ApprovalDelegation.js';
import Department from '../src/models/Department.js';
import Employee from '../src/models/Employee.js';
import EmployeeAudit from '../src/models/EmployeeAudit.js';
import Holiday from '../src/models/Holiday.js';
import OtEntry from '../src/models/OtEntry.js';
import PolicyReplayRun from '../src/models/PolicyReplayRun.js';
import PolicyVersion from '../src/models/PolicyVersion.js';
import ScanBatch from '../src/models/ScanBatch.js';
import ScanPunch from '../src/models/ScanPunch.js';
import Setting from '../src/models/Setting.js';

/**
 * อ่านข้อมูลดิบทุก collection ให้ Primus CFO (`/api/integrations/data`)
 *
 * ── ทำไมเป็นตัวเดียวที่อ่านได้ทุกอย่าง ──────────────────────────────────────
 *
 * สั่งไว้ 2026-12-22: ก่อนหน้านี้ CFO ต้องการข้อมูลใหม่ทีไรก็เพิ่ม route และ
 * deploy ระบบ OT ใหม่ทุกครั้ง (`roster` แล้ว `ot-days`) · ตัวนี้อ่านจาก schema
 * ฟิลด์ที่เพิ่มใน model วันหน้าจึงออกไปเองโดยไม่ต้องแก้ที่นี่ · model ใหม่ต้อง
 * เพิ่มใน `COLLECTIONS` — `test/integrationData.test.js` ตกถ้าลืม
 *
 * ส่งแถวตามที่เก็บ ไม่คำนวณและไม่ join (ref เป็น id) · ตัวเลขที่มีกฎ เช่น
 * ใบซ้ำของ session เดียวกัน ยังต้องอ่านจาก `ot-days`
 *
 * ── สิ่งที่ไม่ออกไป ─────────────────────────────────────────────────────────
 *
 * ทุกอย่างเรื่องรหัสผ่าน: ฟิลด์ที่ตั้ง `select: false` หรือมีคำว่า password ในชื่อ
 * (`passwordHash` `mustChangePassword` `passwordReset`) กับแถว `password_reset` ใน
 * ประวัติทะเบียน — สองอย่างหลังไม่ใช่รหัส แต่บอกว่าบัญชีไหนยังใช้รหัสแรกเข้าอยู่ ·
 * ขอไม่ได้และใช้กรองไม่ได้ เพราะกรองได้ก็คือเดาค่าทีละตัวได้
 *
 * ส่งเฉพาะฟิลด์ที่อยู่ใน schema เศษที่ค้างในเอกสารเก่าจึงไม่ออกไปด้วย · ที่เหลือ
 * ส่งทั้งหมด รวมวันเกิด อีเมล บทบาท และบัญชีระบบ ซึ่ง `roster` ไม่ส่ง
 */
export const COLLECTIONS = Object.freeze({
  employees: Employee,
  departments: Department,
  holidays: Holiday,
  entries: OtEntry,
  'scan-punches': ScanPunch,
  'scan-batches': ScanBatch,
  delegations: ApprovalDelegation,
  settings: Setting,
  'policy-versions': PolicyVersion,
  'policy-replay-runs': PolicyReplayRun,
  'employee-audits': EmployeeAudit,
  'access-logs': AccessLog,
});

export const DEFAULT_LIMIT = 500;
export const MAX_LIMIT = 1000;

/** ไฟล์ทั้งไฟล์ในฟิลด์เดียว — ส่งเมื่อระบุชื่อใน `fields` เท่านั้น และทีละไม่กี่แถว */
const ON_REQUEST = Object.freeze({ 'scan-batches': ['text'] });
export const ON_REQUEST_LIMIT = 10;

const FILTERABLE = new Set(['String', 'Number', 'Boolean', 'Date', 'ObjectId']);
export const RESERVED = new Set(['fields', 'after', 'limit']);
const RANGE = /^(.+)\.(gte|lte)$/;

const secret = (path, type) => type.options?.select === false || /password/i.test(path);

/** แถวที่อ่านได้ของ collection — ดู "สิ่งที่ไม่ออกไป" ข้างบน */
export const readableRows = (name) => (
  name === 'employee-audits' ? { action: { $ne: 'password_reset' } } : {}
);

/** ชื่อมาจาก URL — `COLLECTIONS['constructor']` ต้องไม่ใช่ model */
export const modelOf = (name) => (Object.hasOwn(COLLECTIONS, name) ? COLLECTIONS[name] : null);

/** ฟิลด์ที่ส่งได้ของ schema: path → SchemaType */
function readablePaths(schema) {
  const paths = new Map();
  schema.eachPath((path, type) => {
    if (!secret(path, type) && path !== schema.options.versionKey) paths.set(path, type);
  });
  return paths;
}

function describe(schema, onRequest = []) {
  return [...readablePaths(schema)].map(([name, type]) => {
    const ref = type.options?.ref ?? type.options?.type?.[0]?.ref;
    return {
      name,
      type: type.instance,
      ...(typeof ref === 'string' && { ref }),
      ...(type.schema && { fields: describe(type.schema) }),
      ...(onRequest.includes(name) && { onRequest: true }),
    };
  });
}

/** ฟิลด์ของ collection ให้ผู้เรียกอ่านก่อนเขียนโค้ดดึง */
export const fieldsOf = (name) => describe(modelOf(name).schema, ON_REQUEST[name]);

const refuse = (error) => ({ ok: false, status: 400, error });

/**
 * query string → สิ่งที่ถาม Mongo
 *
 * - `fields=code,name` เลือกฟิลด์ · `totals` ได้ทั้งก้อน `totals.otHours` ได้ตัวเดียว
 * - `period=2026-11` กรองตรงตัว ใส่ชื่อเดิมซ้ำเพื่อขอหลายค่า
 * - `workDate.gte=` / `workDate.lte=` เป็นช่วง · `updatedAt.gte=` ดึงเฉพาะที่เปลี่ยน
 * - `after=<next ของหน้าก่อน>` และ `limit` เดินหน้าถัดไป เรียงตาม `_id`
 *
 * ชื่อที่ไม่รู้จักตอบ 400 ไม่ข้ามเงียบ ๆ เพราะตัวกรองที่สะกดผิดแล้วถูกข้ามคือได้
 * ทั้ง collection กลับไปโดยไม่มีใครรู้ · ค่าผิดชนิดเป็น CastError → 400 ใน `route()`
 */
export function parseDataQuery(name, params) {
  const paths = readablePaths(modelOf(name).schema);
  const onRequest = ON_REQUEST[name] || [];

  const asked = [...new Set(
    params.getAll('fields').join(',').split(',').map((f) => f.trim()).filter(Boolean),
  )];
  const known = (field) => paths.has(field)
    || [...paths.keys()].some((path) => path.startsWith(`${field}.`));
  const strange = asked.find((field) => !known(field));
  if (strange) return refuse(`ไม่มีฟิลด์ ${strange} ใน ${name}`);
  const chosen = asked.length
    // Mongo ไม่รับ `totals` กับ `totals.otHours` พร้อมกัน — ตัวแม่ครอบตัวลูกอยู่แล้ว
    ? asked.filter((field) => !asked.some((other) => field.startsWith(`${other}.`)))
    : [...paths.keys()].filter((path) => !onRequest.includes(path));
  const projection = Object.fromEntries(['_id', ...chosen].map((field) => [field, 1]));

  const cap = chosen.some((field) => onRequest.includes(field)) ? ON_REQUEST_LIMIT : MAX_LIMIT;
  const limit = params.has('limit') ? Number(params.get('limit')) : Math.min(DEFAULT_LIMIT, cap);
  if (!Number.isInteger(limit) || limit < 1 || limit > cap) return refuse(`limit ต้องเป็น 1–${cap}`);

  const conditions = [readableRows(name)];
  if (params.has('after')) {
    const after = params.get('after');
    if (!/^[0-9a-f]{24}$/i.test(after)) return refuse('after ต้องเป็นค่า next ของหน้าก่อน');
    conditions.push({ _id: { $gt: after } });
  }
  for (const key of new Set(params.keys())) {
    if (RESERVED.has(key)) continue;
    const [, path, bound] = RANGE.exec(key) || [null, key, null];
    if (!FILTERABLE.has(paths.get(path)?.instance)) return refuse(`กรองด้วย ${key} ไม่ได้ใน ${name}`);
    const values = params.getAll(key);
    if (bound && values.length > 1) return refuse(`${key} ใส่ได้ค่าเดียว`);
    conditions.push({ [path]: bound ? { [`$${bound}`]: values[0] } : { $in: values } });
  }

  return { ok: true, filter: { $and: conditions }, projection, limit };
}
