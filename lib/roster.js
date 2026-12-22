import { integrationAccess } from './integrationAccess.js';
import { companyFromCode } from '../src/config/companies.js';

/**
 * รายชื่อพนักงานที่ส่งให้ Primus CFO — ชื่อ แผนก บริษัท และสถานะ ของคนในทะเบียน
 *
 * ทำไมมี: CFO ผูกรถแต่ละคันกับรหัสพนักงาน แล้วแสดงชื่อกับแผนกตามที่ ฝ่ายบุคคล
 * แก้ในระบบนี้ (ผู้ใช้ตัดสิน 2026-12-11) · CFO เป็นฝ่ายดึงวันละครั้ง และกดดึงเองได้
 *
 * ส่งเท่าที่ CFO ใช้: รหัส ชื่อ แผนก บริษัท ใช้งานอยู่ไหม และแก้ล่าสุดเมื่อไร ·
 * ไม่ส่งวันเกิด อีเมล บทบาท หรือรหัสผ่าน — คำตอบนี้ออกจากระบบไปแล้วคุมต่อไม่ได้
 *
 * บัญชีที่ไม่ใช่พนักงานในทะเบียน (HR-001, ADMIN) ไม่ถูกส่ง: รหัสของคนในทะเบียน
 * ขึ้นต้นตามบริษัท (`companyFromCode`) ส่วนบัญชีระบบไม่ตรงกับบริษัทไหน
 */

/** ฟิลด์ที่อ่านจาก Employee — ห้ามเพิ่ม passwordHash หรือ birthDate */
export const ROSTER_FIELDS = 'code name department company active updatedAt';

/**
 * ใครเรียกได้ — สามด่าน ตอบสถานะต่างกันเพื่อให้คนตั้งค่ารู้ว่าผิดตรงไหน
 *
 * - ไม่ได้ตั้ง `CFO_ROSTER_KEY` → 404 เหมือนไม่มี route นี้ (ค่าเริ่มต้น ปิดอยู่)
 * - มาทาง Cloudflare (มี `cf-connecting-ip` / `cf-ray`) → 404 · CFO เรียกจาก
 *   เครื่องเดียวกันหรือ LAN เท่านั้น URL สาธารณะจึงไม่ควรตอบรายชื่อแม้มี key
 * - ไม่มี key หรือ key ผิด → 401
 *
 * key เป็นค่าคงที่ใน .env ไม่ใช่ JWT ของคน · เทียบด้วย sha256 + timingSafeEqual
 * ให้ความยาวเท่ากันเสมอ และเวลาไม่บอกว่าตรงกี่ตัวอักษร
 */
export function rosterAccess(headers, key) {
  return integrationAccess(headers, key, 'ต้องใช้ key ของ CFO');
}

/** คนในทะเบียนเท่านั้น — ดูหมายเหตุบนสุด */
export const onRoster = (employee) => companyFromCode(employee?.code) !== null;

/** แถวที่ส่งออก จาก Employee ที่ populate แผนกแล้ว (`code name nameTh`) */
export function rosterRow(employee) {
  const department = employee.department && typeof employee.department === 'object'
    ? {
      code: employee.department.code,
      name: employee.department.name,
      nameTh: employee.department.nameTh || employee.department.name,
    }
    : null;
  return {
    code: employee.code,
    name: employee.name,
    department,
    company: employee.company,
    active: employee.active !== false,
    updatedAt: employee.updatedAt ? new Date(employee.updatedAt).toISOString() : null,
  };
}
