# คู่มือการตั้งค่า Supabase กลางและย้ายข้อมูล (`myhub-prod`)

คู่มือนี้อธิบายขั้นตอนแบบทีละสเต็ปเพื่อรวม `myhub`, `gunkey-condo` และ `subtrack` ไว้บน **Supabase โปรเจกต์เดียว** (ใช้แค่ 1 จากโควต้าฟรี 2 โปรเจกต์)

---

## ขั้นที่ 1: สร้างโปรเจกต์ Supabase กลาง
1. เข้า [Supabase Dashboard](https://supabase.com/dashboard) → กด **New Project**
2. ตั้งชื่อ เช่น `myhub-prod`, เลือก Region ใกล้ไทย (**Singapore `ap-southeast-1`**) และตั้ง Database Password เก็บไว้ให้ดี
3. *(ถ้าโควต้า 2 โปรเจกต์เต็มอยู่แล้ว)* ให้ **Pause** หรือลบโปรเจกต์ที่ไม่ค่อยใช้ก่อน 1 ตัว หรือย้ายแอปทีละตัวแล้วค่อยสลับได้

## ขั้นที่ 2: รัน SQL Scripts เรียงตามลำดับ
เปิด **SQL Editor** ในโปรเจกต์ `myhub-prod` แล้วก๊อปวางรันทีละไฟล์ตามลำดับ:
1. [00_schemas_and_grants.sql](./supabase/00_schemas_and_grants.sql) — สร้าง schema `hub`, `gunkey`, `subtrack` พร้อมสิทธิ์ Least Privilege
2. [01_hub_schema.sql](./supabase/01_hub_schema.sql) — สร้างตาราง `hub.apps`, `hub.quick_notes` + RLS
3. [02_gunkey_schema.sql](./supabase/02_gunkey_schema.sql) — สร้างตาราง GunKey ทั้ง 11 ตารางใน `gunkey`, private bucket `gunkey-uploads` และ RPC `gunkey.restore_gunkey_backup`
4. [03_subtrack_schema.sql](./supabase/03_subtrack_schema.sql) — สร้างตาราง SubTrack ทั้ง 4 ตารางใน `subtrack` + RLS
5. [04_condoloan_schema.sql](./supabase/04_condoloan_schema.sql) — สร้าง schema `condoloan` และตาราง `condoloan.loan_workspaces` + RLS
6. [05_push_notifications_schema.sql](./supabase/05_push_notifications_schema.sql) — สร้างตาราง `hub.push_subscriptions` และ `hub.push_notification_logs` สำหรับแจ้งเตือน PWA บน iPhone/Desktop
7. [06_condoloan_metadata_and_docs.sql](./supabase/06_condoloan_metadata_and_docs.sql) — แยกคอลัมน์ `metadata`, เพิ่ม `revision` กันข้อมูลชนข้ามอุปกรณ์ และสร้าง private bucket `condoloan-docs` สำหรับคลังเอกสารและใบเสร็จคอนโด

> **ความปลอดภัยสำคัญ:** `schema: gunkey` ถูกปิดสิทธิ์จาก `anon` และ `authenticated` โดยสมบูรณ์ เข้าถึงได้เฉพาะฝั่ง Server ที่ใช้ `SUPABASE_SERVICE_ROLE_KEY` เท่านั้น

## ขั้นที่ 3: เปิด Exposed Schemas ใน Data API
1. ไปที่ **Settings → Data API** (หรือ **API → Exposed schemas**)
2. เพิ่มชื่อ schema ที่สร้างใหม่ลงในช่อง **Exposed schemas**:
   ```text
   public, hub, gunkey, subtrack, condoloan
   ```
3. กด **Save**

*(หลังเปิดแล้ว Supabase จะรีโหลด schema cache ของ PostgREST ภายในไม่กี่วินาที)*

## ขั้นที่ 4: ตั้งค่า Environment Variables บนทั้ง 3 โปรเจกต์ Vercel

นำค่า **Project URL**, **Anon Key** (หรือ Publishable key) และ **Service Role Key** (หรือ Secret key) จาก `myhub-prod` มาใส่ดังนี้:

### 1) `myhub` (`myhub.vercel.app`)
```env
NEXT_PUBLIC_SUPABASE_URL=https://<MYHUB_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
MYHUB_OWNER_EMAIL=you@example.com
NEXT_PUBLIC_ALLOW_SIGNUP=true
NEXT_PUBLIC_GUNKEY_URL=https://gunkey-condo.vercel.app
NEXT_PUBLIC_SUBTRACK_URL=https://subtrack.vercel.app
CRON_SECRET=<ข้อความสุ่มยาวๆ>
NEXT_PUBLIC_HUB_SCHEMA=hub
GUNKEY_SUPABASE_SCHEMA=gunkey
SUBTRACK_SUPABASE_SCHEMA=subtrack
NEXT_PUBLIC_CONDOLOAN_SCHEMA=condoloan
# สำหรับ Web Push Notification บน iPhone PWA (สร้างด้วย npx web-push generate-vapid-keys)
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<VAPID_PUBLIC_KEY>
VAPID_PRIVATE_KEY=<VAPID_PRIVATE_KEY>
VAPID_SUBJECT=mailto:you@example.com
```
> **เคล็ดลับ:** หลังสร้างบัญชีเจ้าของบน `/login` เสร็จแล้ว ให้เปลี่ยน `NEXT_PUBLIC_ALLOW_SIGNUP=false` แล้ว Redeploy และปิดการสมัครเองใน Supabase Auth (`Authentication → Sign In / Providers → Allow new users to sign up`)

### 2) `gunkey-condo` (`gunkey-condo.vercel.app`)
```env
SUPABASE_URL=https://<MYHUB_REF>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
SUPABASE_SCHEMA=gunkey
# ค่าอื่นๆ เช่น APP_PASSWORD, VAPID_*, CRON_SECRET ใช้ของเดิมได้เลย
```

### 3) `subtrack` (`subtrack.vercel.app`)
```env
NEXT_PUBLIC_SUPABASE_URL=https://<MYHUB_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY>
NEXT_PUBLIC_SUPABASE_SCHEMA=subtrack
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
# CRON_SECRET ใช้ของเดิมได้เลย
```

## ขั้นที่ 5: ย้ายข้อมูลจริงจาก Supabase เก่า → `myhub-prod`

### A. ย้าย `subtrack` (ปลอดภัยและสะอาดที่สุด)
1. เปิดเว็บ `subtrack` ตัวเดิมที่เชื่อม DB เก่า → ไปหน้า **Settings → Export Backup (JSON)**
2. สมัคร/สร้าง User บน `myhub-prod` (ใช้อีเมลเจ้าของเดียวกันกับที่จะใช้บน `myhub`)
3. อัปเดต ENV ของ `subtrack` บน Vercel ให้ชี้ไปที่ `myhub-prod` + `NEXT_PUBLIC_SUPABASE_SCHEMA=subtrack` แล้ว **Redeploy**
4. ล็อกอินเข้า `subtrack` ด้วยบัญชีใหม่บน `myhub-prod` → **Import Backup (JSON)**

### B. ย้าย `gunkey-condo` (ข้อมูลตาราง + ไฟล์รูป/PDF ใน Storage)
1. เปิดเว็บ `gunkey-condo` ตัวเดิม → ไปหน้าตั้งค่า → **Export Backup (JSON)**
2. ดาวน์โหลดไฟล์ทั้งหมดจาก Supabase เก่า → **Storage → `gunkey-uploads`** (ถ้ามีรูป/สลิป/PDF)
3. อัปโหลดไฟล์ทั้งหมดขึ้น Supabase ใหม่ `myhub-prod` → **Storage → `gunkey-uploads`** (ใช้ชื่อไฟล์เดิมเป๊ะ!)
4. อัปเดต ENV ของ `gunkey-condo` บน Vercel ให้ชี้ไปที่ `myhub-prod` + `SUPABASE_SCHEMA=gunkey` แล้ว **Redeploy**
5. เปิดเว็บ `gunkey-condo` → **Import Backup (JSON)** (ระบบจะเรียก `gunkey.restore_gunkey_backup` เพื่อคืนข้อมูลทั้งหมดแบบ Atomic Transaction)

## ขั้นที่ 6: ตรวจสอบความเรียบร้อยและคืนโควต้าฟรี
1. เปิด `myhub` → ไปหน้า **`/settings`** → กด **ทดสอบการเชื่อมต่อทุก Schema**
2. ตรวจสอบว่าทั้ง `hub`, `gunkey`, และ `subtrack` ขึ้นสถานะสีเขียว ✅
3. ตรวจสอบหน้าแรกของ `myhub` ว่า Live Widget ของ GunKey Condo และ SubTrack ดึงข้อมูลจริงได้ครบ
4. เมื่อทุกอย่างทำงานปกติ 100% สามารถ **Pause** หรือลบ Supabase โปรเจกต์เก่า เพื่อคืนโควต้าฟรี (เหลือไว้ทำ `myhub-dev` หรือเก็บเป็นโควต้าสำรองได้ 1 โปรเจกต์!)
