// منصتي API — Supabase Edge Function (Deno)
// All client access goes through here. Postgres is locked down with RLS and no policies.
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Ctx = {
  token: string | null;
  user: any | null;
  deviceId: string | null;
  body: any;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}
function err(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    throw new Error(`db ${res.status}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
  }
  return data;
}
const select = (table: string, query: string) => rest(`${table}?${query}`);
const insert = (table: string, rows: unknown) =>
  rest(table, { method: "POST", body: JSON.stringify(rows) });
const update = (table: string, query: string, patch: unknown) =>
  rest(`${table}?${query}`, { method: "PATCH", body: JSON.stringify(patch) });
const del = (table: string, query: string) =>
  rest(`${table}?${query}`, { method: "DELETE" });

async function rpc(fn: string, args: unknown) {
  return rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
}

// ---------- crypto ----------
const enc = new TextEncoder();
function b64(buf: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}
function fromB64(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$150000$${b64(salt.buffer)}$${b64(bits)}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  const salt = fromB64(parts[2]);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  const a = new Uint8Array(bits);
  const b = fromB64(parts[3]);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function randomToken(bytes = 32) {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// AES-GCM for secrets at rest (national id, ai key). Key derived from service role key.
async function secretKey() {
  const base = await crypto.subtle.importKey("raw", enc.encode(SB_KEY), "PBKDF2", false, ["deriveKey"]);
  return await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode("mansati-secret-v1"), iterations: 100000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encryptSecret(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await secretKey();
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain));
  return `v1.${b64(iv.buffer)}.${b64(ct)}`;
}
export async function decryptSecret(payload: string): Promise<string> {
  const [v, ivB64, ctB64] = payload.split(".");
  if (v !== "v1") throw new Error("bad secret format");
  const key = await secretKey();
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(ivB64) },
    key,
    fromB64(ctB64),
  );
  return new TextDecoder().decode(pt);
}

// ---------- helpers ----------
const PHONE_RE = /^01[0125][0-9]{8}$/;
const AR_DIGITS: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };
export function normalizePhone(input: string): string {
  if (!input) return "";
  let s = String(input).trim().replace(/[٠-٩]/g, (d) => AR_DIGITS[d] || d);
  s = s.replace(/[\s\-()]/g, "");
  if (s.startsWith("+20")) s = "0" + s.slice(3);
  else if (s.startsWith("0020")) s = "0" + s.slice(4);
  else if (s.startsWith("20") && s.length === 12) s = "0" + s.slice(2);
  return s;
}
export function maskNationalId(id: string | null): string | null {
  if (!id) return null;
  const clean = id.replace(/\D/g, "");
  if (clean.length < 6) return "••••";
  return `${clean.slice(0, 3)}•••••••${clean.slice(-4)}`;
}
async function audit(actor: any, action: string, targetType: string | null, targetId: string | null, details: unknown, ip: string | null) {
  try {
    await insert("audit_log", {
      actor_id: actor?.id ?? null,
      actor_role: actor?.role ?? null,
      action,
      target_type: targetType,
      target_id: targetId,
      details: details ?? null,
      ip,
    });
  } catch (_) { /* audit must never break the request */ }
}
const TEACHER_ALL = ["content", "payments", "grading", "students", "codes", "notes", "parents", "settings", "stats", "assistants", "leaderboard"];
function perms(user: any): string[] {
  if (!user) return [];
  if (user.role === "teacher") return TEACHER_ALL;
  if (user.role === "assistant") {
    const p = user.permissions || {};
    return TEACHER_ALL.filter((k) => p[k] === true);
  }
  return [];
}
function can(user: any, perm: string) {
  return perms(user).includes(perm);
}
function requireStaff(user: any, perm: string) {
  if (!user || (user.role !== "teacher" && user.role !== "assistant")) throw new HttpError(403, "غير مصرح");
  if (!can(user, perm)) throw new HttpError(403, "لا تملك الصلاحية لهذا الإجراء");
}
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---------- session ----------
async function currentUser(ctx: Ctx) {
  if (!ctx.token) return null;
  const rows = await select("sessions", `token=eq.${encodeURIComponent(ctx.token)}&select=*,users(*)`);
  const s = rows?.[0];
  if (!s || s.revoked) return null;
  if (ctx.deviceId && s.device_id !== ctx.deviceId) return null;
  const user = s.users;
  if (!user || !user.is_active) return null;
  return user;
}

async function startSession(user: any, deviceId: string, userAgent: string) {
  const token = randomToken(32);
  await insert("sessions", { token, user_id: user.id, device_id: deviceId, user_agent: userAgent });
  await rest("devices?on_conflict=user_id,device_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ user_id: user.id, device_id: deviceId, label: deviceLabel(userAgent), last_seen: new Date().toISOString(), active: true }),
  });
  return token;
}
function deviceLabel(ua: string) {
  if (!ua) return "جهاز غير معروف";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Android";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac";
  return "متصفح";
}

async function activeOtherDevice(userId: string, deviceId: string) {
  const rows = await select("sessions", `user_id=eq.${userId}&revoked=eq.false&select=device_id,last_seen,user_agent&order=last_seen.desc`);
  const other = (rows || []).find((r: any) => r.device_id !== deviceId);
  if (!other) return null;
  return { device_id: other.device_id, label: deviceLabel(other.user_agent || ""), last_seen: other.last_seen };
}

// ---------- access control ----------
async function enrollmentFor(student: any, lesson: any, course: any) {
  const nowIso = new Date().toISOString();
  const rows = await select(
    "enrollments",
    `student_id=eq.${student.id}&or=(and(target_type.eq.lesson,target_id.eq.${lesson.id}),and(target_type.eq.course,target_id.eq.${course.id}),and(target_type.eq.grade,target_id.is.null))&select=*&order=created_at.desc`,
  );
  const live = (rows || []).filter((e: any) => !e.expires_at || e.expires_at > nowIso);
  // a grade-wide enrollment carries the grade in a separate row shape
  const gradeRows = (rows || []).filter((e: any) => e.target_type === "grade");
  if (gradeRows.length) {
    const liveGrade = gradeRows.filter((e: any) => !e.expires_at || e.expires_at > nowIso);
    if (liveGrade.length) return liveGrade[0];
  }
  return live[0] || null;
}

async function lessonUnlocked(student: any, lesson: any, course: any) {
  if (lesson.is_free || course.is_free) return { unlocked: true, reason: null };
  const enr = await enrollmentFor(student, lesson, course);
  if (!enr) return { unlocked: false, reason: "no_access" };
  if (lesson.requires_previous_exam) {
    const prev = await select("lessons", `course_id=eq.${course.id}&sort=lt.${lesson.sort}&is_published=eq.true&select=id,title,sort&order=sort.desc&limit=1`);
    const p = prev?.[0];
    if (p) {
      const exams = await select("exams", `lesson_id=eq.${p.id}&kind=eq.exam&is_published=eq.true&select=id,pass_percent`);
      const ex = exams?.[0];
      if (ex) {
        const at = await select("attempts", `student_id=eq.${student.id}&exam_id=eq.${ex.id}&status=in.(submitted,graded)&select=total_score,max_score,essay_score&order=submitted_at.desc`);
        const passed = (at || []).some((a: any) => {
          const total = Number(a.auto_score || 0) + Number(a.essay_score ?? 0);
          return a.max_score > 0 && (total / Number(a.max_score)) * 100 >= Number(ex.pass_percent);
        });
        if (!passed) return { unlocked: false, reason: "locked_exam", previous_lesson: p };
      }
    }
  }
  return { unlocked: true, reason: null };
}

async function pointsFor(studentId: string) {
  const rows = await select("points", `student_id=eq.${studentId}&select=points`);
  return Number(rows?.[0]?.points || 0);
}

async function recomputePoints(studentId: string) {
  const s = (await select("settings", "id=eq.1&select=honor_weights"))?.[0];
  const w = s?.honor_weights || { exam: 1, homework: 0.5 };
  const rows = await select(
    "attempts",
    `student_id=eq.${studentId}&status=in.(submitted,graded)&select=id,auto_score,essay_score,max_score,exams(kind)`,
  );
  let total = 0;
  for (const a of rows || []) {
    if (!a.max_score) continue;
    const score = Number(a.auto_score || 0) + Number(a.essay_score ?? 0);
    const pct = (score / Number(a.max_score)) * 100;
    const kind = a.exams?.kind === "homework" ? "homework" : "exam";
    total += pct * Number(w[kind] ?? 1);
  }
  await rest("points?on_conflict=student_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ student_id: studentId, points: Math.round(total * 100) / 100, updated_at: new Date().toISOString() }),
  });
  return total;
}

async function notify(userId: string, title: string, body: string, kind = "info") {
  try { await insert("notifications", { user_id: userId, title, body, kind }); } catch (_) {}
}

// ---------- storage helpers ----------
async function signedUpload(kind: string, filename: string) {
  const bucket = kind === "receipt" ? "receipts" : "lesson-files";
  const safe = filename.replace(/[^\w.\-\u0600-\u06FF]/g, "_").slice(-80);
  const path = `${new Date().toISOString().slice(0, 10)}/${randomToken(8)}-${safe}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/upload/sign/${bucket}/${path}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  if (!res.ok) throw new HttpError(500, "تعذر تجهيز الرفع");
  const data = await res.json();
  return { bucket, path, token: data.token, signed_url: `${SB_URL}/storage/v1${data.url}` };
}
async function signedDownload(bucket: string, path: string, seconds = 120) {
  const res = await fetch(`${SB_URL}/storage/v1/object/sign/${bucket}/${path}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: seconds }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return `${SB_URL}/storage/v1${data.signedURL}`;
}

// ---------- public / student actions ----------
const publicSettings = (s: any) => ({
  platform_name: s.platform_name,
  teacher_name: s.teacher_name,
  subject: s.subject,
  logo_url: s.logo_url,
  vodafone_cash: s.vodafone_cash,
  instapay: s.instapay,
  fawry_service_code: s.fawry_service_code,
  support_phone: s.support_phone,
});

async function getSettings() {
  const rows = await select("settings", "id=eq.1");
  return rows?.[0] || {};
}

async function studentSummary(student: any) {
  const nowIso = new Date().toISOString();
  const enr = await select("enrollments", `student_id=eq.${student.id}&select=*,order=created_at.desc`);
  const attempts = await select("attempts", `student_id=eq.${student.id}&select=id,exam_id,status,total_score,auto_score,essay_score,max_score,submitted_at,exams(title,kind,lesson_id,pass_percent)`);
  const lessons = await select("lessons", `is_published=eq.true&select=id,course_id,sort,title`);
  const done = new Set((attempts || []).filter((a: any) => a.status !== "in_progress").map((a: any) => a.exams?.lesson_id));
  return { enrollments: enr || [], attempts: attempts || [], lessons: lessons || [], doneLessons: [...done] };
}

const ACTIONS: Record<string, (ctx: Ctx) => Promise<Response>> = {
  "ping": async () => json({ ok: true, time: new Date().toISOString() }),

  "auth.signup": async ({ body }) => {
    const full_name = String(body.full_name || "").trim();
    const phone = normalizePhone(body.phone || "");
    const parent_phone = normalizePhone(body.parent_phone || "");
    const governorate = String(body.governorate || "").trim();
    const grade = Number(body.grade);
    const national_id = String(body.national_id || "").replace(/\D/g, "");
    const password = String(body.password || "");
    if (full_name.split(/\s+/).length < 2) return err("اكتب الاسم رباعي");
    if (!PHONE_RE.test(phone)) return err("رقم هاتف الطالب غير صحيح");
    if (!PHONE_RE.test(parent_phone)) return err("رقم هاتف ولي الأمر غير صحيح");
    if (parent_phone === phone) return err("رقم ولي الأمر لازم يكون مختلف عن رقم الطالب");
    if (![1, 2, 3].includes(grade)) return err("اختر الصف الدراسي");
    if (!governorate) return err("اختر المحافظة");
    if (grade === 3 && national_id.length !== 14) return err("الرقم القومي مطلوب للصف الثالث (14 رقماً)");
    if (password.length < 8) return err("كلمة المرور 8 أحرف على الأقل");
    const existing = await select("users", `phone=eq.${phone}&select=id`);
    if (existing?.length) return err("الرقم مسجل بالفعل، سجّل الدخول");
    const hash = await hashPassword(password);
    const rows = await insert("users", {
      role: "student", full_name, phone, parent_phone, governorate, grade,
      national_id_enc: national_id ? await encryptSecret(national_id) : null,
      password_hash: hash,
    });
    return json({ ok: true, user: { id: rows[0].id } });
  },

  "auth.login": async ({ body, deviceId }) => {
    const phone = normalizePhone(body.phone || "");
    const password = String(body.password || "");
    const dev = String(body.device_id || deviceId || "").slice(0, 80);
    const ua = String(body.user_agent || "").slice(0, 300);
    if (!dev) return err("جهاز غير معروف");
    const rows = await select("users", `phone=eq.${phone}&select=*`);
    const user = rows?.[0];
    const ok = user ? await verifyPassword(password, user.password_hash) : false;
    await insert("login_events", { user_id: user?.id ?? null, phone, ok, reason: ok ? null : "bad_credentials" }).catch(() => {});
    if (!ok) return err("رقم الهاتف أو كلمة المرور غير صحيحة", 401);
    if (!user.is_active) return err("الحساب موقوف، تواصل مع الدعم", 403);
    if (user.role === "student") {
      const other = await activeOtherDevice(user.id, dev);
      if (other) {
        await insert("login_events", { user_id: user.id, phone, ok: false, reason: "device_locked" }).catch(() => {});
        return json({ error: "device_locked", active_device: other }, 409);
      }
    }
    const token = await startSession(user, dev, ua);
    return json({
      ok: true,
      token,
      user: {
        id: user.id, role: user.role, full_name: user.full_name, phone: user.phone,
        grade: user.grade, governorate: user.governorate, permissions: perms(user),
        must_reset: user.must_reset,
      },
    });
  },

  "auth.me": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const u = ctx.user;
    return json({
      user: {
        id: u.id, role: u.role, full_name: u.full_name, phone: u.phone, parent_phone: u.parent_phone,
        grade: u.grade, governorate: u.governorate, permissions: perms(u),
        national_id_masked: maskNationalId(u.national_id_enc ? "(hidden)" : null),
      },
      settings: publicSettings(await getSettings()),
    });
  },

  "auth.logout": async (ctx) => {
    if (ctx.token) await update("sessions", `token=eq.${encodeURIComponent(ctx.token)}`, { revoked: true });
    return json({ ok: true });
  },

  "auth.change_password": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const oldPw = String(ctx.body.old_password || "");
    const newPw = String(ctx.body.new_password || "");
    if (newPw.length < 8) return err("كلمة المرور الجديدة 8 أحرف على الأقل");
    if (!(await verifyPassword(oldPw, ctx.user.password_hash))) return err("كلمة المرور الحالية غير صحيحة");
    await update("users", `id=eq.${ctx.user.id}`, { password_hash: await hashPassword(newPw), must_reset: false });
    return json({ ok: true });
  },

  "auth.request_reset": async ({ body }) => {
    const phone = normalizePhone(body.phone || "");
    const rows = await select("users", `phone=eq.${phone}&select=id`);
    if (rows?.length) {
      await insert("notifications", { user_id: rows[0].id, title: "طلب استعادة كلمة المرور", body: "تم إرسال طلبك للمدرس لمراجعته.", kind: "reset" }).catch(() => {});
    }
    return json({ ok: true, message: "تم إرسال الطلب. المدرس أو المساعد هيديك كود إعادة التعيين." });
  },

  "auth.reset_with_code": async ({ body }) => {
    const phone = normalizePhone(body.phone || "");
    const code = String(body.code || "").trim().toUpperCase();
    const newPw = String(body.new_password || "");
    if (newPw.length < 8) return err("كلمة المرور 8 أحرف على الأقل");
    const rows = await select("users", `phone=eq.${phone}&select=id,reset_code,reset_code_expires_at`);
    const u = rows?.[0];
    if (!u || !u.reset_code || u.reset_code !== code) return err("الكود غير صحيح");
    if (u.reset_code_expires_at && new Date(u.reset_code_expires_at) < new Date()) return err("انتهت صلاحية الكود");
    await update("users", `id=eq.${u.id}`, { password_hash: await hashPassword(newPw), reset_code: null, reset_code_expires_at: null, must_reset: false });
    await update("sessions", `user_id=eq.${u.id}`, { revoked: true });
    return json({ ok: true });
  },

  "catalog.home": async (ctx) => {
    const s = await getSettings();
    const grade = ctx.user?.grade ?? Number(ctx.body.grade || 3);
    const courses = await select("courses", `grade=eq.${grade}&is_published=eq.true&select=*&order=sort.asc`);
    const courseIds = (courses || []).map((c: any) => c.id);
    let lessons: any[] = [];
    if (courseIds.length) {
      lessons = await select("lessons", `course_id=in.(${courseIds.join(",")})&is_published=eq.true&select=id,course_id,title,sort,duration_seconds,is_free,video_provider`);
    }
    let mine: any = null;
    if (ctx.user) mine = await studentSummary(ctx.user);
    return json({ settings: publicSettings(s), grade, courses: courses || [], lessons: lessons || [], me: mine });
  },

  "catalog.course": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const id = String(ctx.body.course_id || "");
    const course = (await select("courses", `id=eq.${id}&select=*`))?.[0];
    if (!course) return err("الكورس غير موجود", 404);
    const chapters = await select("chapters", `course_id=eq.${id}&select=*&order=sort.asc`);
    const lessons = await select("lessons", `course_id=eq.${id}&is_published=eq.true&select=*&order=sort.asc`);
    const exams = await select("exams", `course_id=eq.${id}&select=id,lesson_id,kind,title,pass_percent,max_attempts`);
    const out = [];
    for (const l of lessons || []) {
      const lock = await lessonUnlocked(ctx.user, l, course);
      out.push({ ...l, unlocked: lock.unlocked, lock_reason: lock.reason, exam: (exams || []).find((e: any) => e.lesson_id === l.id) || null });
    }
    return json({ course, chapters: chapters || [], lessons: out });
  },

  "catalog.lesson": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const id = String(ctx.body.lesson_id || "");
    const lesson = (await select("lessons", `id=eq.${id}&is_published=eq.true&select=*`))?.[0];
    if (!lesson) return err("الحصة غير موجودة", 404);
    const course = (await select("courses", `id=eq.${lesson.course_id}&select=*`))?.[0];
    const lock = await lessonUnlocked(ctx.user, lesson, course);
    if (!lock.unlocked) return json({ error: lock.reason, locked: true }, 403);
    const files = await select("lesson_files", `lesson_id=eq.${id}&select=id,name,size_bytes,storage_path`);
    const withUrls = [];
    for (const f of files || []) {
      withUrls.push({ id: f.id, name: f.name, size_bytes: f.size_bytes, url: await signedDownload("lesson-files", f.storage_path, 300) });
    }
    const exam = (await select("exams", `lesson_id=eq.${id}&kind=eq.exam&is_published=eq.true&select=id,title,duration_minutes,pass_percent,max_attempts`))?.[0] || null;
    const views = (await select("lesson_views", `student_id=eq.${ctx.user.id}&lesson_id=eq.${id}&select=views`))?.[0]?.views || 0;
    const qs = await select("lesson_questions", `student_id=eq.${ctx.user.id}&lesson_id=eq.${id}&select=id,text,answer,created_at,answered_at&order=created_at.desc`);
    return json({ lesson, course, files: withUrls, exam, views, view_limit: lesson.view_limit, questions: qs || [] });
  },

  "lesson.view": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const lessonId = String(ctx.body.lesson_id || "");
    const lesson = (await select("lessons", `id=eq.${lessonId}&select=id,view_limit,course_id`))?.[0];
    if (!lesson) return err("الحصة غير موجودة", 404);
    const course = (await select("courses", `id=eq.${lesson.course_id}&select=*`))?.[0];
    const lock = await lessonUnlocked(ctx.user, lesson, course);
    if (!lock.unlocked) return err("لا تملك صلاحية مشاهدة هذه الحصة", 403);
    const row = (await select("lesson_views", `student_id=eq.${ctx.user.id}&lesson_id=eq.${lessonId}&select=*`))?.[0];
    const views = Number(row?.views || 0);
    if (lesson.view_limit && views >= lesson.view_limit) return err("انتهى عدد مرات مشاهدة هذه الحصة", 403);
    if (row) {
      await update("lesson_views", `id=eq.${row.id}`, { views: views + 1, last_at: new Date().toISOString() });
    } else {
      await insert("lesson_views", { student_id: ctx.user.id, lesson_id: lessonId, views: 1 });
    }
    return json({ ok: true, views: views + 1, view_limit: lesson.view_limit });
  },

  "lesson.ask": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const text = String(ctx.body.text || "").trim();
    if (text.length < 3) return err("اكتب سؤالك");
    const rows = await insert("lesson_questions", { student_id: ctx.user.id, lesson_id: String(ctx.body.lesson_id || ""), text });
    const staff = await select("users", `role=in.(teacher,assistant)&is_active=eq.true&select=id`);
    for (const s of staff || []) await notify(s.id, "سؤال جديد من طالب", text.slice(0, 120), "question");
    return json({ ok: true, question: rows[0] });
  },

  "file.signed_upload": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const kind = ctx.body.kind === "receipt" ? "receipt" : "lesson";
    if (kind === "lesson" && !can(ctx.user, "content")) return err("غير مصرح", 403);
    return json(await signedUpload(kind, String(ctx.body.filename || "file")));
  },
};

Object.assign(ACTIONS, {
  "exam.get": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const id = String(ctx.body.exam_id || "");
    const exam = (await select("exams", `id=eq.${id}&select=*`))?.[0];
    if (!exam) return err("الامتحان غير موجود", 404);
    const questions = await select("questions", `exam_id=eq.${id}&select=id,type,text,points,sort&order=sort.asc`);
    const options = await select("options", `question_id=in.(${(questions || []).map((q: any) => q.id).join(",") || "00000000-0000-0000-0000-000000000000"})&select=id,question_id,text,sort&order=sort.asc`);
    const attempts = await select("attempts", `student_id=eq.${ctx.user.id}&exam_id=eq.${id}&select=id,attempt_no,status,total_score,auto_score,essay_score,max_score,submitted_at&order=attempt_no.desc`);
    return json({
      exam,
      questions: (questions || []).map((q: any) => ({ ...q, options: (options || []).filter((o: any) => o.question_id === q.id) })),
      attempts: attempts || [],
      attempts_left: Math.max(0, Number(exam.max_attempts) - (attempts || []).filter((a: any) => a.status !== "in_progress").length),
    });
  },

  "exam.start": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const id = String(ctx.body.exam_id || "");
    const exam = (await select("exams", `id=eq.${id}&select=*`))?.[0];
    if (!exam) return err("الامتحان غير موجود", 404);
    if (!exam.is_published) return err("الامتحان غير متاح حالياً", 403);
    if (exam.due_at && new Date(exam.due_at) < new Date()) return err("انتهى موعد التسليم", 403);
    const open = await select("attempts", `student_id=eq.${ctx.user.id}&exam_id=eq.${id}&status=eq.in_progress&select=*`);
    if (open?.length) return json({ attempt: open[0] });
    const all = await select("attempts", `student_id=eq.${ctx.user.id}&exam_id=eq.${id}&select=id,status`);
    const used = (all || []).filter((a: any) => a.status !== "in_progress").length;
    if (used >= Number(exam.max_attempts)) return err("استنفدت المحاولات. تواصل مع المدرس لفتح الامتحان", 403);
    const qs = await select("questions", `exam_id=eq.${id}&select=id,points`);
    const maxScore = (qs || []).reduce((s: number, q: any) => s + Number(q.points || 0), 0);
    const rows = await insert("attempts", { student_id: ctx.user.id, exam_id: id, attempt_no: used + 1, max_score: maxScore });
    return json({ attempt: rows[0] });
  },

  "exam.submit": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const attemptId = String(ctx.body.attempt_id || "");
    const attempt = (await select("attempts", `id=eq.${attemptId}&student_id=eq.${ctx.user.id}&select=*,exams(*)`))?.[0];
    if (!attempt) return err("المحاولة غير موجودة", 404);
    if (attempt.status !== "in_progress") return err("تم تسليم هذه المحاولة بالفعل", 409);
    const exam = attempt.exams;
    if (exam.duration_minutes) {
      const deadline = new Date(attempt.started_at).getTime() + Number(exam.duration_minutes) * 60000 + 60000;
      if (Date.now() > deadline) {
        await update("attempts", `id=eq.${attemptId}`, { status: "expired", submitted_at: new Date().toISOString() });
        return err("انتهى وقت الامتحان", 409);
      }
    }
    const questions = await select("questions", `exam_id=eq.${exam.id}&select=*`);
    const options = await select("options", `question_id=in.(${(questions || []).map((q: any) => q.id).join(",") || "00000000-0000-0000-0000-000000000000"})&select=*`);
    const submitted: any[] = Array.isArray(ctx.body.answers) ? ctx.body.answers : [];
    let auto = 0;
    let hasEssay = false;
    for (const q of questions || []) {
      const ans = submitted.find((a: any) => a.question_id === q.id);
      if (q.type === "mcq") {
        const chosen = ans?.option_id ? (options || []).find((o: any) => o.id === ans.option_id && o.question_id === q.id) : null;
        const score = chosen?.is_correct ? Number(q.points) : 0;
        auto += score;
        await insert("answers", { attempt_id: attemptId, question_id: q.id, option_id: chosen?.id ?? null, score });
      } else {
        hasEssay = true;
        await insert("answers", { attempt_id: attemptId, question_id: q.id, text: String(ans?.text || ""), score: null });
      }
    }
    const status = hasEssay ? "submitted" : "graded";
    await update("attempts", `id=eq.${attemptId}`, {
      submitted_at: new Date().toISOString(), auto_score: auto, status,
      essay_score: hasEssay ? null : 0,
    });
    if (!hasEssay) await recomputePoints(ctx.user.id);
    return json({ ok: true, status, auto_score: auto, awaiting_manual: hasEssay });
  },

  "results.list": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const rows = await select("attempts", `student_id=eq.${ctx.user.id}&select=id,exam_id,attempt_no,status,auto_score,essay_score,max_score,submitted_at,exams(title,kind,pass_percent)&order=submitted_at.desc`);
    const graded = (rows || []).filter((r: any) => r.status === "graded");
    const pct = graded.length
      ? graded.reduce((s: number, r: any) => s + ((Number(r.auto_score) + Number(r.essay_score || 0)) / Math.max(1, Number(r.max_score))) * 100, 0) / graded.length
      : 0;
    return json({ attempts: rows || [], average: Math.round(pct * 10) / 10, points: await pointsFor(ctx.user.id) });
  },

  "leaderboard.get": async (ctx) => {
    const grade = Number(ctx.body.grade || ctx.user?.grade || 3);
    const rows = await select(
      "points",
      `select=points,student_id,users!inner(full_name,grade,governorate)&users.grade=eq.${grade}&order=points.desc&limit=50`,
    );
    const top = (rows || []).slice(0, 10).map((r: any, i: number) => ({
      rank: i + 1, name: r.users?.full_name, governorate: r.users?.governorate, points: Number(r.points),
      me: ctx.user ? r.student_id === ctx.user.id : false,
    }));
    let mine = null;
    if (ctx.user) {
      const idx = (rows || []).findIndex((r: any) => r.student_id === ctx.user.id);
      if (idx >= 0) mine = { rank: idx + 1, points: Number(rows[idx].points) };
    }
    return json({ top, mine, grade });
  },

  "payments.mine": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const rows = await select("payments", `student_id=eq.${ctx.user.id}&select=*&order=created_at.desc&limit=20`);
    const out = [];
    for (const p of rows || []) out.push({ ...p, receipt_url: p.receipt_path ? await signedDownload("receipts", p.receipt_path, 300) : null });
    return json({ payments: out });
  },

  "payment.create": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const method = String(ctx.body.method || "");
    if (!["instapay", "vodafone", "fawry", "code"].includes(method)) return err("وسيلة دفع غير صحيحة");
    const targetType = String(ctx.body.target_type || "course");
    const targetId = ctx.body.target_id ? String(ctx.body.target_id) : null;
    if (!["course", "grade", "lesson"].includes(targetType)) return err("نوع الاشتراك غير صحيح");
    let amount = 0;
    if (targetType === "course") {
      const c = (await select("courses", `id=eq.${targetId}&select=price`))?.[0];
      if (!c) return err("المحتوى غير موجود", 404);
      amount = Number(c.price);
    } else if (targetType === "lesson") {
      const l = (await select("lessons", `id=eq.${targetId}&select=course_id`))?.[0];
      const c = l ? (await select("courses", `id=eq.${l.course_id}&select=price`))?.[0] : null;
      amount = Number(ctx.body.amount || 0) || Number(c?.price || 0);
    }
    const pending = await select("payments", `student_id=eq.${ctx.user.id}&target_type=eq.${targetType}&target_id=eq.${targetId}&status=eq.pending&select=id`);
    if (pending?.length) return err("لديك طلب قيد المراجعة لنفس المحتوى");
    const rows = await insert("payments", {
      student_id: ctx.user.id, target_type: targetType, target_id: targetId, method,
      amount, sender_wallet: String(ctx.body.sender_wallet || ""), reference: String(ctx.body.reference || ""),
      receipt_path: ctx.body.receipt_path ? String(ctx.body.receipt_path) : null,
    });
    const staff = await select("users", `role=eq.teacher&select=id`);
    for (const s of staff || []) await notify(s.id, "طلب دفع جديد", `${ctx.user.full_name} — ${amount} ج.م`, "payment");
    return json({ ok: true, payment: rows[0] });
  },

  "code.redeem": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const code = String(ctx.body.code || "").trim().toUpperCase();
    const rows = await select("activation_codes", `code=eq.${code}&select=*`);
    const c = rows?.[0];
    if (!c) return err("الكود غير صحيح");
    if (c.status !== "available") return err("هذا الكود مستخدم بالفعل");
    await update("activation_codes", `id=eq.${c.id}`, { status: "used", used_by: ctx.user.id, used_at: new Date().toISOString() });
    const days = c.target_type === "course" ? 90 : 30;
    await insert("enrollments", {
      student_id: ctx.user.id, target_type: c.target_type, target_id: c.target_id,
      source: "code", expires_at: new Date(Date.now() + days * 86400000).toISOString(),
    });
    await notify(ctx.user.id, "تم تفعيل الكود", "تم تفعيل المحتوى على حسابك.");
    return json({ ok: true });
  },

  "notes.list": async (ctx) => {
    const grade = Number(ctx.body.grade || ctx.user?.grade || 3);
    const products = await select("note_products", `grade=eq.${grade}&is_active=eq.true&select=*`);
    let orders: any[] = [];
    if (ctx.user) orders = await select("note_orders", `student_id=eq.${ctx.user.id}&select=*,note_products(title)&order=created_at.desc`);
    return json({ products: products || [], orders: orders || [] });
  },

  "notes.order": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const p = (await select("note_products", `id=eq.${String(ctx.body.product_id || "")}&select=*`))?.[0];
    if (!p) return err("المذكرة غير موجودة", 404);
    const governorate = String(ctx.body.governorate || ctx.user.governorate || "");
    const address = String(ctx.body.address || "");
    if (!governorate || !address) return err("اكتب المحافظة والعنوان");
    const total = Number(p.price) + Number(p.shipping || 0);
    const orderNo = "BK-" + Math.floor(1000 + Math.random() * 9000);
    const rows = await insert("note_orders", { order_no: orderNo, student_id: ctx.user.id, product_id: p.id, governorate, address, total });
    await notify(ctx.user.id, `طلب المذكرة ${orderNo}`, "تم استلام طلبك، جارٍ التجهيز.", "note");
    return json({ ok: true, order: rows[0] });
  },

  "notifications.list": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const rows = await select("notifications", `user_id=eq.${ctx.user.id}&select=*&order=created_at.desc&limit=30`);
    return json({ notifications: rows || [] });
  },

  "notifications.read": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    await update("notifications", `user_id=eq.${ctx.user.id}&is_read=eq.false`, { is_read: true });
    return json({ ok: true });
  },

  "profile.update": async (ctx) => {
    if (!ctx.user) return err("غير مسجل", 401);
    const patch: any = {};
    if (ctx.body.full_name) patch.full_name = String(ctx.body.full_name).trim();
    if (ctx.body.parent_phone) {
      const pp = normalizePhone(ctx.body.parent_phone);
      if (!PHONE_RE.test(pp) || pp === ctx.user.phone) return err("رقم ولي الأمر غير صحيح");
      patch.parent_phone = pp;
    }
    if (ctx.body.governorate) patch.governorate = String(ctx.body.governorate);
    if (Object.keys(patch).length) await update("users", `id=eq.${ctx.user.id}`, patch);
    return json({ ok: true });
  },
});

// ---------- admin actions ----------
Object.assign(ACTIONS, {
  "admin.stats": async (ctx) => {
    requireStaff(ctx.user, "stats");
    const students = await select("users", "role=eq.student&select=grade,created_at");
    const pays = await select("payments", "status=eq.approved&select=amount,created_at");
    const pending = await select("payments", "status=eq.pending&select=id");
    const essays = await select("answers", "score=is.null&select=id");
    const byGrade: Record<string, number> = {};
    for (const s of students || []) byGrade[s.grade] = (byGrade[s.grade] || 0) + 1;
    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const revenue = (pays || []).filter((p: any) => new Date(p.created_at) >= monthStart).reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
    const recent = await select("audit_log", "select=action,target_type,created_at,actor_role&order=created_at.desc&limit=8");
    return json({ students: (students || []).length, byGrade, revenue, pending: (pending || []).length, essays: (essays || []).length, recent: recent || [] });
  },

  "admin.courses.list": async (ctx) => {
    requireStaff(ctx.user, "content");
    const grade = Number(ctx.body.grade || 3);
    const courses = await select("courses", `grade=eq.${grade}&select=*&order=sort.asc`);
    const lessons = await select("lessons", `select=id,course_id,title,sort,is_published,duration_seconds,video_provider`);
    return json({ courses: courses || [], lessons: lessons || [] });
  },

  "admin.course.upsert": async (ctx) => {
    requireStaff(ctx.user, "content");
    const b = ctx.body.course || {};
    const patch: any = {
      grade: Number(b.grade), title: String(b.title || "").trim(),
      description: b.description ?? null, kind: b.kind || "month",
      price: Number(b.price || 0), is_free: !!b.is_free,
      access_days: b.access_days ? Number(b.access_days) : null,
      sort: Number(b.sort || 0), is_published: b.is_published !== false,
    };
    if (!patch.title) return err("عنوان الكورس مطلوب");
    let row;
    if (b.id) row = (await update("courses", `id=eq.${b.id}`, patch))?.[0];
    else row = (await insert("courses", patch))?.[0];
    await audit(ctx.user, "course.upsert", "course", row?.id, patch, null);
    return json({ ok: true, course: row });
  },

  "admin.course.delete": async (ctx) => {
    requireStaff(ctx.user, "content");
    await del("courses", `id=eq.${String(ctx.body.id)}`);
    await audit(ctx.user, "course.delete", "course", String(ctx.body.id), null, null);
    return json({ ok: true });
  },

  "admin.lesson.upsert": async (ctx) => {
    requireStaff(ctx.user, "content");
    const b = ctx.body.lesson || {};
    const patch: any = {
      course_id: b.course_id, chapter_id: b.chapter_id || null,
      title: String(b.title || "").trim(), description: b.description ?? null,
      sort: Number(b.sort || 0),
      video_provider: ["youtube", "url", "hls", "none"].includes(b.video_provider) ? b.video_provider : "youtube",
      video_ref: b.video_ref ? String(b.video_ref).trim() : null,
      duration_seconds: b.duration_seconds ? Number(b.duration_seconds) : null,
      view_limit: b.view_limit ? Number(b.view_limit) : null,
      is_free: !!b.is_free, requires_previous_exam: b.requires_previous_exam !== false,
      is_published: b.is_published !== false,
    };
    if (!patch.title || !patch.course_id) return err("العنوان والكورس مطلوبان");
    let row;
    if (b.id) row = (await update("lessons", `id=eq.${b.id}`, patch))?.[0];
    else row = (await insert("lessons", patch))?.[0];
    await audit(ctx.user, "lesson.upsert", "lesson", row?.id, { title: patch.title }, null);
    return json({ ok: true, lesson: row });
  },

  "admin.lesson.delete": async (ctx) => {
    requireStaff(ctx.user, "content");
    await del("lessons", `id=eq.${String(ctx.body.id)}`);
    await audit(ctx.user, "lesson.delete", "lesson", String(ctx.body.id), null, null);
    return json({ ok: true });
  },

  "admin.lesson.attach_file": async (ctx) => {
    requireStaff(ctx.user, "content");
    const row = (await insert("lesson_files", {
      lesson_id: String(ctx.body.lesson_id), name: String(ctx.body.name || "ملف"),
      storage_path: String(ctx.body.path), size_bytes: ctx.body.size ? Number(ctx.body.size) : null,
    }))?.[0];
    return json({ ok: true, file: row });
  },

  "admin.exams.list": async (ctx) => {
    requireStaff(ctx.user, "content");
    const exams = await select("exams", "select=*,questions(count)&order=created_at.desc");
    return json({ exams: exams || [] });
  },

  "admin.exam.upsert": async (ctx) => {
    requireStaff(ctx.user, "content");
    const b = ctx.body.exam || {};
    const patch: any = {
      course_id: b.course_id || null, lesson_id: b.lesson_id || null,
      kind: b.kind === "homework" ? "homework" : "exam",
      title: String(b.title || "").trim(),
      duration_minutes: Number(b.duration_minutes || 30),
      pass_percent: Number(b.pass_percent || 60),
      max_attempts: Number(b.max_attempts || 3),
      due_at: b.due_at || null,
      is_required: b.is_required !== false,
      is_published: b.is_published !== false,
    };
    if (!patch.title) return err("عنوان الامتحان مطلوب");
    let row;
    if (b.id) row = (await update("exams", `id=eq.${b.id}`, patch))?.[0];
    else row = (await insert("exams", patch))?.[0];
    await audit(ctx.user, "exam.upsert", "exam", row?.id, { title: patch.title }, null);
    return json({ ok: true, exam: row });
  },

  "admin.exam.delete": async (ctx) => {
    requireStaff(ctx.user, "content");
    await del("exams", `id=eq.${String(ctx.body.id)}`);
    await audit(ctx.user, "exam.delete", "exam", String(ctx.body.id), null, null);
    return json({ ok: true });
  },

  "admin.exam.questions": async (ctx) => {
    requireStaff(ctx.user, "content");
    const id = String(ctx.body.exam_id);
    const questions = await select("questions", `exam_id=eq.${id}&select=*&order=sort.asc`);
    const options = await select("options", `question_id=in.(${(questions || []).map((q: any) => q.id).join(",") || "00000000-0000-0000-0000-000000000000"})&select=*&order=sort.asc`);
    return json({
      questions: (questions || []).map((q: any) => ({ ...q, options: (options || []).filter((o: any) => o.question_id === q.id) })),
    });
  },

  "admin.question.upsert": async (ctx) => {
    requireStaff(ctx.user, "content");
    const b = ctx.body.question || {};
    const type = b.type === "essay" ? "essay" : "mcq";
    const patch: any = {
      exam_id: b.exam_id, type, text: String(b.text || "").trim(),
      points: Number(b.points || 1), sort: Number(b.sort || 0),
    };
    if (!patch.text) return err("نص السؤال مطلوب");
    let row;
    if (b.id) row = (await update("questions", `id=eq.${b.id}`, patch))?.[0];
    else row = (await insert("questions", patch))?.[0];
    if (type === "mcq" && Array.isArray(b.options)) {
      await del("options", `question_id=eq.${row.id}`);
      for (let i = 0; i < b.options.length; i++) {
        const o = b.options[i];
        if (!o?.text) continue;
        await insert("options", { question_id: row.id, text: String(o.text), is_correct: !!o.is_correct, sort: i });
      }
    }
    return json({ ok: true, question: row });
  },

  "admin.question.delete": async (ctx) => {
    requireStaff(ctx.user, "content");
    await del("questions", `id=eq.${String(ctx.body.id)}`);
    return json({ ok: true });
  },

  "admin.grading.queue": async (ctx) => {
    requireStaff(ctx.user, "grading");
    const rows = await select("answers", "score=is.null&select=*,questions(text,points,type),attempts(id,student_id,exam_id,auto_score,max_score,submitted_at,users(full_name),exams(title,kind))&limit=100");
    return json({ queue: rows || [] });
  },

  "admin.grade.save": async (ctx) => {
    requireStaff(ctx.user, "grading");
    const answerId = String(ctx.body.answer_id);
    const score = Number(ctx.body.score);
    const a = (await select("answers", `id=eq.${answerId}&select=*,questions(points),attempts(id,student_id,exam_id)`))?.[0];
    if (!a) return err("الإجابة غير موجودة", 404);
    if (score < 0 || score > Number(a.questions?.points || 0)) return err("الدرجة خارج النطاق");
    await update("answers", `id=eq.${answerId}`, { score, note: ctx.body.note ? String(ctx.body.note) : null, graded_by: ctx.user.id, graded_at: new Date().toISOString() });
    const pending = await select("answers", `attempt_id=eq.${a.attempts.id}&score=is.null&select=id`);
    if (!pending?.length) {
      const all = await select("answers", `attempt_id=eq.${a.attempts.id}&select=score`);
      const essayTotal = (all || []).reduce((s: number, r: any) => s + Number(r.score || 0), 0);
      await update("attempts", `id=eq.${a.attempts.id}`, { essay_score: essayTotal, status: "graded" });
      await recomputePoints(a.attempts.student_id);
      const exam = (await select("exams", `id=eq.${a.attempts.exam_id}&select=title`))?.[0];
      await notify(a.attempts.student_id, "تم تصحيح امتحانك", `${exam?.title || "امتحان"} — شوف النتيجة`, "grade");
    }
    await audit(ctx.user, "grade.save", "answer", answerId, { score }, null);
    return json({ ok: true });
  },

  "admin.payments.list": async (ctx) => {
    requireStaff(ctx.user, "payments");
    const status = ["pending", "approved", "rejected"].includes(ctx.body.status) ? ctx.body.status : "pending";
    const rows = await select("payments", `status=eq.${status}&select=*,users!payments_student_id_fkey(full_name,phone,grade)&order=created_at.desc&limit=100`);
    const out = [];
    for (const p of rows || []) out.push({ ...p, receipt_url: p.receipt_path ? await signedDownload("receipts", p.receipt_path, 300) : null });
    return json({ payments: out });
  },

  "admin.payment.review": async (ctx) => {
    requireStaff(ctx.user, "payments");
    const id = String(ctx.body.payment_id);
    const decision = ctx.body.decision === "approve" ? "approved" : "rejected";
    const p = (await select("payments", `id=eq.${id}&select=*`))?.[0];
    if (!p) return err("الطلب غير موجود", 404);
    if (p.status !== "pending") return err("تم مراجعة الطلب بالفعل");
    await update("payments", `id=eq.${id}`, {
      status: decision, reason: decision === "rejected" ? String(ctx.body.reason || "بدون سبب") : null,
      reviewed_by: ctx.user.id, reviewed_at: new Date().toISOString(),
    });
    if (decision === "approved") {
      const days = p.target_type === "lesson" ? 7 : p.target_type === "course" ? 90 : 30;
      await insert("enrollments", {
        student_id: p.student_id, target_type: p.target_type, target_id: p.target_id,
        source: "payment", expires_at: new Date(Date.now() + days * 86400000).toISOString(), created_by: ctx.user.id,
      });
      await notify(p.student_id, "تم اعتماد الدفع", "تم تفعيل المحتوى على حسابك.");
    } else {
      await notify(p.student_id, "تم رفض طلب الدفع", String(ctx.body.reason || ""));
    }
    await audit(ctx.user, "payment.review", "payment", id, { decision, amount: p.amount }, null);
    return json({ ok: true });
  },

  "admin.codes.list": async (ctx) => {
    requireStaff(ctx.user, "codes");
    const rows = await select("activation_codes", "select=*,users(full_name,phone)&order=created_at.desc&limit=200");
    return json({ codes: rows || [] });
  },

  "admin.codes.generate": async (ctx) => {
    requireStaff(ctx.user, "codes");
    const count = Math.min(200, Math.max(1, Number(ctx.body.count || 10)));
    const targetType = ["course", "grade", "lesson"].includes(ctx.body.target_type) ? ctx.body.target_type : "course";
    const targetId = ctx.body.target_id || null;
    const grade = Number(ctx.body.grade || 3);
    const batch = crypto.randomUUID();
    const out = [];
    for (let i = 0; i < count; i++) {
      const code = `MNS-${grade}-${randomToken(3).toUpperCase()}-${new Date().getFullYear()}`;
      out.push({ code, target_type: targetType, target_id: targetId, batch_id: batch });
    }
    await insert("activation_codes", out);
    await audit(ctx.user, "codes.generate", "activation_codes", batch, { count, targetType }, null);
    return json({ ok: true, codes: out.map((o) => o.code), batch });
  },

  "admin.students.list": async (ctx) => {
    requireStaff(ctx.user, "students");
    const grade = ctx.body.grade ? Number(ctx.body.grade) : null;
    const q = grade ? `role=eq.student&grade=eq.${grade}&select=*&order=created_at.desc&limit=300` : "role=eq.student&select=*&order=created_at.desc&limit=300";
    const rows = await select("users", q);
    const devs = await select("devices", "select=*");
    return json({
      students: (rows || []).map((s: any) => ({
        id: s.id, full_name: s.full_name, phone: s.phone, parent_phone: s.parent_phone,
        grade: s.grade, governorate: s.governorate, is_active: s.is_active, created_at: s.created_at,
        national_id_masked: s.national_id_enc ? "محمي" : null,
        device: (devs || []).find((d: any) => d.user_id === s.id && d.active) || null,
      })),
    });
  },

  "admin.student.force_logout": async (ctx) => {
    requireStaff(ctx.user, "students");
    const id = String(ctx.body.student_id);
    await update("sessions", `user_id=eq.${id}`, { revoked: true });
    await update("devices", `user_id=eq.${id}`, { active: false });
    await notify(id, "تم تسجيل الخروج", "تم إنهاء الجلسة من إدارة المنصة.");
    await audit(ctx.user, "student.force_logout", "user", id, null, null);
    return json({ ok: true });
  },

  "admin.student.grant": async (ctx) => {
    requireStaff(ctx.user, "students");
    const id = String(ctx.body.student_id);
    const targetType = ["course", "grade", "lesson"].includes(ctx.body.target_type) ? ctx.body.target_type : "course";
    const days = Number(ctx.body.days || 30);
    await insert("enrollments", {
      student_id: id, target_type: targetType, target_id: ctx.body.target_id || null,
      source: "grant", expires_at: new Date(Date.now() + days * 86400000).toISOString(), created_by: ctx.user.id,
    });
    await notify(id, "تم منحك وصولاً", `تم تفعيل المحتوى لمدة ${days} يوماً.`);
    await audit(ctx.user, "student.grant", "user", id, { targetType, days }, null);
    return json({ ok: true });
  },

  "admin.student.reopen_exam": async (ctx) => {
    requireStaff(ctx.user, "students");
    const id = String(ctx.body.student_id);
    const examId = String(ctx.body.exam_id);
    await update("attempts", `student_id=eq.${id}&exam_id=eq.${examId}`, { status: "expired" });
    await notify(id, "تم فتح الامتحان لك", "يمكنك المحاولة مرة أخرى.");
    await audit(ctx.user, "student.reopen_exam", "user", id, { examId }, null);
    return json({ ok: true });
  },

  "admin.student.reset_password": async (ctx) => {
    requireStaff(ctx.user, "students");
    const id = String(ctx.body.student_id);
    const code = randomToken(3).toUpperCase();
    await update("users", `id=eq.${id}`, { reset_code: code, reset_code_expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString() });
    await update("sessions", `user_id=eq.${id}`, { revoked: true });
    await audit(ctx.user, "student.reset_password", "user", id, null, null);
    return json({ ok: true, code });
  },

  "admin.parents.list": async (ctx) => {
    requireStaff(ctx.user, "parents");
    const rows = await select("users", "role=eq.student&select=id,full_name,parent_phone,grade&order=full_name.asc&limit=300");
    const attempts = await select("attempts", "status=in.(submitted,graded)&select=student_id,auto_score,essay_score,max_score,submitted_at,exams(title,pass_percent)&order=submitted_at.desc");
    const reports = await select("parent_reports", "select=*&order=created_at.desc&limit=200");
    const out = (rows || []).map((s: any) => {
      const last = (attempts || []).find((a: any) => a.student_id === s.id);
      let message = "";
      if (last) {
        const total = Number(last.auto_score || 0) + Number(last.essay_score ?? 0);
        const pct = last.max_score ? Math.round((total / Number(last.max_score)) * 100) : 0;
        message = `ولي أمر الطالب ${s.full_name}: حصل نجلكم على ${total}/${last.max_score} في ${last.exams?.title || "الامتحان"} (${pct}%).`;
      } else {
        message = `ولي أمر الطالب ${s.full_name}: لم يسلم أي امتحان حتى الآن.`;
      }
      const sent = (reports || []).find((r: any) => r.student_id === s.id);
      return { ...s, message, sent_at: sent?.sent_at || null };
    });
    return json({ parents: out });
  },

  "admin.parent.mark_sent": async (ctx) => {
    requireStaff(ctx.user, "parents");
    const row = (await insert("parent_reports", {
      student_id: String(ctx.body.student_id), kind: "exam",
      message: String(ctx.body.message || ""), sent_at: new Date().toISOString(), sent_by: ctx.user.id,
    }))?.[0];
    return json({ ok: true, report: row });
  },

  "admin.notes.products": async (ctx) => {
    requireStaff(ctx.user, "notes");
    const products = await select("note_products", "select=*&order=grade.asc");
    const orders = await select("note_orders", "select=*,users(full_name,phone),note_products(title)&order=created_at.desc&limit=100");
    return json({ products: products || [], orders: orders || [] });
  },

  "admin.notes.product_upsert": async (ctx) => {
    requireStaff(ctx.user, "notes");
    const b = ctx.body.product || {};
    const patch: any = {
      grade: Number(b.grade), title: String(b.title || "").trim(), description: b.description ?? null,
      pages: b.pages ? Number(b.pages) : null, price: Number(b.price || 0),
      shipping: Number(b.shipping || 0), is_active: b.is_active !== false,
    };
    if (!patch.title) return err("عنوان المذكرة مطلوب");
    const row = b.id ? (await update("note_products", `id=eq.${b.id}`, patch))?.[0] : (await insert("note_products", patch))?.[0];
    return json({ ok: true, product: row });
  },

  "admin.notes.order_status": async (ctx) => {
    requireStaff(ctx.user, "notes");
    const status = ["preparing", "shipped", "delivered", "canceled"].includes(ctx.body.status) ? ctx.body.status : "preparing";
    await update("note_orders", `id=eq.${String(ctx.body.order_id)}`, { status, updated_at: new Date().toISOString() });
    return json({ ok: true });
  },

  "admin.leaderboard.settings": async (ctx) => {
    requireStaff(ctx.user, "leaderboard");
    const s = await getSettings();
    if (ctx.body.honor_enabled) await update("settings", "id=eq.1", { honor_enabled: ctx.body.honor_enabled, updated_at: new Date().toISOString() });
    if (ctx.body.honor_weights) await update("settings", "id=eq.1", { honor_weights: ctx.body.honor_weights, updated_at: new Date().toISOString() });
    return json({ ok: true, honor_enabled: ctx.body.honor_enabled || s.honor_enabled, honor_weights: ctx.body.honor_weights || s.honor_weights });
  },

  "admin.assistants.list": async (ctx) => {
    requireStaff(ctx.user, "assistants");
    const rows = await select("users", "role=eq.assistant&select=id,full_name,phone,permissions,is_active");
    return json({ assistants: rows || [] });
  },

  "admin.assistant.upsert": async (ctx) => {
    requireStaff(ctx.user, "assistants");
    const b = ctx.body.assistant || {};
    const patch: any = {
      full_name: String(b.full_name || "").trim(), phone: normalizePhone(b.phone || ""),
      permissions: b.permissions || {}, is_active: b.is_active !== false, role: "assistant",
    };
    if (!patch.full_name || !PHONE_RE.test(patch.phone)) return err("الاسم والرقم مطلوبان");
    if (b.password) patch.password_hash = await hashPassword(String(b.password));
    let row;
    if (b.id) {
      row = (await update("users", `id=eq.${b.id}`, patch))?.[0];
    } else {
      const exists = await select("users", `phone=eq.${patch.phone}&select=id`);
      if (exists?.length) return err("الرقم مسجل بالفعل");
      if (!patch.password_hash) return err("كلمة مرور المساعد مطلوبة");
      row = (await insert("users", patch))?.[0];
    }
    await audit(ctx.user, "assistant.upsert", "user", row?.id, { permissions: patch.permissions }, null);
    return json({ ok: true, assistant: row });
  },

  "admin.settings.get": async (ctx) => {
    requireStaff(ctx.user, "settings");
    const s = await getSettings();
    return json({ settings: { ...s, ai_key_enc: s.ai_key_enc ? "set" : null } });
  },

  "admin.settings.update": async (ctx) => {
    requireStaff(ctx.user, "settings");
    const b = ctx.body.settings || {};
    const patch: any = {};
    for (const k of ["platform_name", "teacher_name", "subject", "logo_url", "vodafone_cash", "instapay", "fawry_service_code", "support_phone"]) {
      if (b[k] !== undefined) patch[k] = b[k];
    }
    if (b.ai_provider !== undefined) patch.ai_provider = b.ai_provider;
    if (b.ai_model !== undefined) patch.ai_model = b.ai_model;
    if (b.ai_key) patch.ai_key_enc = await encryptSecret(String(b.ai_key));
    if (Object.keys(patch).length) {
      patch.updated_at = new Date().toISOString();
      await update("settings", "id=eq.1", patch);
      await audit(ctx.user, "settings.update", "settings", "1", { keys: Object.keys(patch) }, null);
    }
    return json({ ok: true });
  },

  "admin.audit.list": async (ctx) => {
    requireStaff(ctx.user, "settings");
    const rows = await select("audit_log", "select=*&order=created_at.desc&limit=100");
    return json({ entries: rows || [] });
  },

  "admin.lesson_questions.list": async (ctx) => {
    requireStaff(ctx.user, "content");
    const rows = await select("lesson_questions", "select=*,users(full_name),lessons(title)&order=created_at.desc&limit=100");
    return json({ questions: rows || [] });
  },

  "admin.lesson_questions.answer": async (ctx) => {
    requireStaff(ctx.user, "content");
    await update("lesson_questions", `id=eq.${String(ctx.body.question_id)}`, {
      answer: String(ctx.body.answer || ""), answered_by: ctx.user.id, answered_at: new Date().toISOString(),
    });
    return json({ ok: true });
  },
});

// ---------- entry ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const ip = req.headers.get("x-forwarded-for") || null;
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const url = new URL(req.url);
    const action = String(body.action || url.searchParams.get("action") || "");
    const auth = req.headers.get("authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : (body.token || null);
    const deviceId = String(body.device_id || req.headers.get("x-device-id") || "") || null;
    const ctx: Ctx = { token, user: null, deviceId, body };
    if (token) ctx.user = await currentUser(ctx);
    const fn = ACTIONS[action];
    if (!fn) return err("إجراء غير معروف: " + action, 404);
    return await fn(ctx);
  } catch (e) {
    if (e instanceof HttpError) return err(e.message, e.status);
    console.error("api error", e);
    return err("حدث خطأ غير متوقع", 500);
  }
});
