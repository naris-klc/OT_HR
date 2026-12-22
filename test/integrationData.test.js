import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import {
  COLLECTIONS, DEFAULT_LIMIT, MAX_LIMIT, ON_REQUEST_LIMIT, RESERVED, fieldsOf, modelOf, parseDataQuery, readableRows,
} from '../lib/integrationData.js';

/**
 * ข้อมูลดิบทุก collection ที่ Primus CFO ดึง (GET /api/integrations/data)
 *
 * สิ่งที่ต้องไม่พัง: ครบทุก model · รหัสผ่านออกไม่ได้ทั้งทางอ่านและทางกรอง ·
 * ตัวกรองที่สะกดผิดต้องถูกปฏิเสธ ไม่ใช่ได้ทั้ง collection · เดินหน้าได้ครบทุกแถว
 *
 * Run with: npm test
 */

const parse = (name, qs) => parseDataQuery(name, new URLSearchParams(qs));
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('ทุก model ใน src/models อ่านได้จาก API นี้', () => {
  const files = readdirSync(new URL('../src/models', import.meta.url))
    .filter((file) => file !== 'model.js').map((file) => file.replace('.js', ''));
  assert.ok(files.length >= 12);
  assert.deepEqual(Object.values(COLLECTIONS).map((Model) => Model.modelName).sort(), files.sort());
});

test('เรื่องรหัสผ่าน: ไม่อยู่ในรายการฟิลด์ ไม่ออกโดยปริยาย ขอไม่ได้ กรองไม่ได้', () => {
  assert.ok(!/password/i.test(JSON.stringify(Object.keys(COLLECTIONS).map(fieldsOf))));
  for (const [name, field] of [['employees', 'passwordHash'], ['employees', 'mustChangePassword'], ['employee-audits', 'passwordReset']]) {
    assert.ok(COLLECTIONS[name].schema.path(field), `${field} เปลี่ยนชื่อ เทสต์นี้ต้องเปลี่ยนตาม`);
    assert.ok(!(field in parse(name, '').projection), field);
    for (const qs of [`fields=${field}`, `fields=_id,${field}`, `${field}=true`, `${field}.gte=$2`]) {
      assert.equal(parse(name, qs).status, 400, qs);
    }
  }
});

test('แถวตั้งรหัสผ่านใหม่ในประวัติทะเบียนไม่ออก แม้ขอตรง ๆ', () => {
  const hidden = { action: { $ne: 'password_reset' } };
  assert.deepEqual(readableRows('employee-audits'), hidden);
  assert.deepEqual(parse('employee-audits', 'action=password_reset').filter.$and[0], hidden);
});

test('ทุกฟิลด์ที่ตั้ง select: false ถูกซ่อน ไม่ใช่เฉพาะชื่อที่รู้จักวันนี้', () => {
  for (const [name, Model] of Object.entries(COLLECTIONS)) {
    const { projection } = parse(name, '');
    Model.schema.eachPath((path, type) => {
      if (type.options?.select === false) assert.ok(!(path in projection), `${name}.${path}`);
    });
    // ต้องเป็น projection แบบเลือกเข้า — แบบตัดออกจะปล่อยฟิลด์ที่ schema ไม่รู้จัก
    assert.ok(Object.values(projection).every((v) => v === 1) && Object.keys(projection).length > 1, name);
  }
});

test('ไฟล์สแกนทั้งไฟล์ส่งเมื่อขอเท่านั้น และทีละไม่กี่แถว', () => {
  assert.ok(!('text' in parse('scan-batches', '').projection));
  assert.equal(fieldsOf('scan-batches').find((field) => field.name === 'text').onRequest, true);
  const asked = parse('scan-batches', 'fields=filename,text');
  assert.deepEqual([asked.projection, asked.limit], [{ _id: 1, filename: 1, text: 1 }, ON_REQUEST_LIMIT]);
  assert.equal(parse('scan-batches', 'fields=text&limit=11').status, 400);
});

test('กรองตรงตัว หลายค่า และช่วง', () => {
  const asked = parse('entries', 'period=2026-11&status=approved&status=pending_hr&workDate.gte=2026-11-01&workDate.lte=2026-11-15');
  assert.deepEqual(asked.filter, { $and: [
    {},
    { period: { $in: ['2026-11'] } },
    { status: { $in: ['approved', 'pending_hr'] } },
    { workDate: { $gte: '2026-11-01' } },
    { workDate: { $lte: '2026-11-15' } },
  ] });
  assert.deepEqual(parse('entries', '').filter, { $and: [{}] });
});

test('ชื่อที่ไม่รู้จักและตัวดำเนินการของ Mongo ตอบ 400 ไม่ข้ามเงียบ ๆ', () => {
  for (const qs of ['perod=2026-11', 'period.gt=1', '$where=1', 'period[$ne]=x', 'segments=x', 'fields=nope', 'workDate.gte=a&workDate.gte=b']) {
    assert.equal(parse('entries', qs).status, 400, qs);
  }
});

test('ฟิลด์ลูกกับฟิลด์แม่ที่ขอพร้อมกันเหลือแม่ตัวเดียว', () => {
  assert.deepEqual(parse('entries', 'fields=totals.otHours,totals,period').projection, { _id: 1, totals: 1, period: 1 });
  assert.deepEqual(parse('entries', 'fields=totals.otHours').projection, { _id: 1, 'totals.otHours': 1 });
});

test('เดินหน้า: after ต่อจากแถวสุดท้าย · limit อยู่ในช่วง', () => {
  const id = 'a'.repeat(24);
  assert.deepEqual(parse('holidays', `after=${id}&year=2026`).filter, { $and: [
    {}, { _id: { $gt: id } }, { year: { $in: ['2026'] } },
  ] });
  assert.equal(parse('holidays', '').limit, DEFAULT_LIMIT);
  assert.equal(parse('holidays', `limit=${MAX_LIMIT}`).limit, MAX_LIMIT);
  for (const qs of ['after=', 'after=abc', 'limit=', 'limit=0', 'limit=-1', 'limit=1.5', 'limit=x', `limit=${MAX_LIMIT + 1}`]) {
    assert.equal(parse('holidays', qs).status, 400, qs);
  }
});

test('ชื่อพารามิเตอร์ของ API ไม่ชนกับชื่อฟิลด์ · ชื่อ collection จาก URL ไม่หลุดไปที่ prototype', () => {
  for (const [name, Model] of Object.entries(COLLECTIONS)) {
    for (const key of RESERVED) assert.equal(Model.schema.path(key), undefined, `${name}.${key}`);
  }
  for (const name of ['constructor', '__proto__', 'toString', 'Employee', '']) assert.equal(modelOf(name), null, name);
});

test('ทั้งสอง route ใช้ด่านของ CFO ก่อนอ่านฐาน อ่านอย่างเดียว และไม่ให้ cache', () => {
  for (const path of ['app/api/integrations/data/route.js', 'app/api/integrations/data/[collection]/route.js']) {
    const code = source(path);
    const guard = code.indexOf('rosterAccess(req.headers, process.env.CFO_ROSTER_KEY)');
    assert.ok(guard > 0 && guard < code.search(/countDocuments\(|Model\.find\(/), path);
    assert.match(code, /if \(!access\.ok\) return fail\(access\.error, access\.status\);/);
    assert.match(code, /'Cache-Control', 'no-store/);
    assert.deepEqual(code.match(/export const \w+/g), ['export const GET']);
  }
});
