# คู่มือการเพิ่มแอปใหม่ใน `myhub` (ใน 3 ขั้นตอน)

แอปใหม่ทั้งหมดในอนาคตสามารถสร้างรวมไว้ในโปรเจกต์ `myhub` ภายใต้เส้นทาง `/apps/<slug>` เพื่อใช้ระบบ **Login กลาง (SSO บนโดเมนเดียว)**, **App Switcher**, **Theme Light/Dark** และ **Supabase โปรเจกต์กลาง** ร่วมกันได้ทันที

ตัวอย่างที่สร้างไว้ให้ดูเป็นต้นแบบ: **`src/app/apps/notes/page.tsx`** + **`src/components/NotesAppClient.tsx`**

---

## ขั้นตอนที่ 1: สร้าง Schema แยกสำหรับแอปใหม่
1. คัดลอกไฟล์ [`supabase/templates/new_app_schema.sql`](./supabase/templates/new_app_schema.sql) เป็น `supabase/04_<ชื่อแอป>_schema.sql`
2. แทนที่คำว่า `REPLACE_SCHEMA_NAME` ด้วยชื่อ schema ตัวพิมพ์เล็ก (เช่น `finance`, `habits`, `inventory`)
3. แก้คอลัมน์ของตารางให้ตรงกับความต้องการ แล้วรันใน Supabase SQL Editor
4. ไปที่ **Settings → Data API → Exposed schemas** แล้วเพิ่มชื่อ schema ใหม่ต่อท้าย

## ขั้นตอนที่ 2: สร้างหน้า Route ภายใต้ `src/app/apps/<slug>/`
1. สร้างไฟล์ `src/app/apps/<slug>/page.tsx` (Server Component):
   - เรียก `await requireOwnerSession()` จาก `@/lib/supabase/server`
   - ดึงข้อมูลเริ่มต้นผ่าน `await getSupabaseServerClient('<ชื่อ schema>')`
   - ครอบด้วย `<AppShell>` เพื่อให้ได้ Navbar + App Switcher กลางอัตโนมัติ
2. สร้าง Client Component ใน `src/components/<Name>Client.tsx`:
   - เรียก `getSupabaseBrowserClient('<ชื่อ schema>')` จาก `@/lib/supabase/client` สำหรับ CRUD ฝั่ง Client
   - *(แนะนำ)* รองรับ Preview Mode ด้วย `localStorage` เมื่อ `mode === 'preview'` เหมือน `NotesAppClient.tsx`

## ขั้นตอนที่ 3: ลงทะเบียนแอปบนหน้า Launcher
เลือกได้ 2 วิธี:
- **วิธีไวสุด:** เปิดหน้าแรกของ `myhub` → กด **+ เพิ่มแอป** → เลือกประเภท **ใน MyHub (Internal)** → ใส่ URL เช่น `/apps/<slug>` และระบุ Schema Name
- **ถ้าต้องการให้ติดมากับโค้ดเริ่มต้น:** เพิ่มรายการใน `getDefaultHubApps()` ใน [`src/lib/registry.ts`](./src/lib/registry.ts)

---

### เคล็ดลับเมื่อแอปใหม่มี Widget สรุปหน้าแรก
1. เพิ่มฟังก์ชันคำนวณสรุปแบบ Pure Function ใน `src/lib/widgets.ts`
2. เพิ่มการดึงข้อมูลแบบแยก `try/catch` ใน `src/lib/server/widgets-data.ts`
3. แสดงการ์ดสรุปใหม่ใน `src/components/HubDashboardClient.tsx`
