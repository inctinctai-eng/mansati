/* منصتي — واجهة الطالب والمدرس */
const CFG = {
  api: "https://qoduffcenhheosawiekq.supabase.co/functions/v1/api",
  anon: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFvZHVmZmNlbmhoZW9zYXdpZWtxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5ODk1ODIsImV4cCI6MjExMzU2NTU4Mn0.BEBsSZcwQOI1KBCoCw4isgksdPavvXpLnJuVT5vRuSE",
  storage: "https://qoduffcenhheosawiekq.supabase.co/storage/v1",
};

const S = {
  token: localStorage.getItem("mns_token") || null,
  user: JSON.parse(localStorage.getItem("mns_user") || "null"),
  device: (() => {
    let d = localStorage.getItem("mns_device");
    if (!d) { d = crypto.randomUUID(); localStorage.setItem("mns_device", d); }
    return d;
  })(),
  settings: {},
  cache: {},
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => `${Number(n || 0).toLocaleString("ar-EG")} ج.م`;
const dt = (s) => (s ? new Date(s).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" }) : "—");
const dOnly = (s) => (s ? new Date(s).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" }) : "—");
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function toast(msg, ms = 2600) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), ms);
}

async function api(action, payload = {}, opts = {}) {
  const body = { action, ...payload, device_id: S.device };
  const res = await fetch(CFG.api, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CFG.anon, ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}) },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const e = new Error(data.error || "خطأ في الاتصال");
    e.status = res.status;
    e.data = data;
    if (res.status === 401 && S.token && !opts.noLogout) logoutLocal();
    throw e;
  }
  return data;
}

function setSession(token, user) {
  S.token = token; S.user = user;
  localStorage.setItem("mns_token", token || "");
  localStorage.setItem("mns_user", JSON.stringify(user || null));
}
function logoutLocal() {
  S.token = null; S.user = null;
  localStorage.removeItem("mns_token"); localStorage.removeItem("mns_user");
}
async function logout() {
  try { await api("auth.logout", {}, { noLogout: true }); } catch {}
  logoutLocal();
  location.hash = "#/login";
}

const PERM_LABEL = {
  content: "المحتوى والحصص", payments: "مراجعة المدفوعات", grading: "التصحيح",
  students: "الطلاب", codes: "أكواد التفعيل", notes: "المذكرات والطلبات",
  parents: "متابعة أولياء الأمور", settings: "الإعدادات", stats: "الإحصائيات",
  assistants: "المساعدين", leaderboard: "لوحة الشرف",
};
const can = (perm) => !!S.user && (S.user.role === "teacher" || (S.user.permissions || []).includes(perm));

/* ---------- theme ---------- */
function initTheme() {
  const dark = localStorage.getItem("mns_theme") === "dark";
  document.documentElement.classList.toggle("dark", dark);
}
function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  localStorage.setItem("mns_theme", dark ? "dark" : "light");
  render();
}
initTheme();

/* ---------- shells ---------- */
function brand() {
  return `<a class="brand" href="#/"><span class="logo">م</span><span>${esc(S.settings.platform_name || "منصتي")}</span></a>`;
}
function themeBtn() {
  return `<button class="btn btn-ghost btn-sm" onclick="toggleTheme()" title="الوضع الليلي">${document.documentElement.classList.contains("dark") ? "☀︎" : "☾"}</button>`;
}
function publicHeader() {
  return `<header class="top"><div class="container">
    ${brand()}
    <nav class="main">
      <a href="#/">الرئيسية</a>
      <a href="#/login">تسجيل الدخول</a>
      <a href="#/signup">إنشاء حساب</a>
    </nav>
    <div class="spacer"></div>
    ${themeBtn()}
    <a class="btn btn-primary btn-sm" href="#/login">دخول</a>
  </div></header>`;
}
const STUDENT_NAV = [
  ["#/student", "الرئيسية", "⌂"],
  ["#/student/courses", "كورساتي", "▤"],
  ["#/student/results", "نتائجي", "◈"],
  ["#/student/leaderboard", "لوحة الشرف", "★"],
  ["#/student/notes", "المذكرات", "▣"],
  ["#/student/account", "حسابي", "☺"],
];
function studentHeader() {
  const active = location.hash;
  return `<header class="top"><div class="container">
    ${brand()}
    <nav class="main">${STUDENT_NAV.map(([h, l]) => `<a href="${h}" class="${active === h ? "active" : ""}">${l}</a>`).join("")}</nav>
    <div class="spacer"></div>
    ${themeBtn()}
    <a class="row" href="#/student/account" style="gap:8px">
      <span class="avatar">${esc((S.user?.full_name || "؟").trim()[0] || "؟")}</span>
      <span class="small" style="font-weight:700">${esc(S.user?.full_name || "")}</span>
    </a>
  </div></header>
  <div class="bottom-nav">${STUDENT_NAV.map(([h, l, i]) => `<a href="${h}" class="${active === h ? "active" : ""}"><span class="ico">${i}</span>${l}</a>`).join("")}</div>`;
}
const ADMIN_NAV = [
  ["#/admin", "الإحصائيات", "stats"],
  ["#/admin/content", "الكورسات والحصص", "content"],
  ["#/admin/exams", "الامتحانات والواجبات", "content"],
  ["#/admin/grading", "التصحيح اليدوي", "grading"],
  ["#/admin/payments", "طلبات الدفع", "payments"],
  ["#/admin/codes", "أكواد التفعيل", "codes"],
  ["#/admin/students", "الطلاب", "students"],
  ["#/admin/parents", "متابعة ولي الأمر", "parents"],
  ["#/admin/notes", "المذكرات والطلبات", "notes"],
  ["#/admin/leaderboard", "لوحة الشرف", "leaderboard"],
  ["#/admin/assistants", "المساعدين والصلاحيات", "assistants"],
  ["#/admin/settings", "الإعدادات", "settings"],
];
function adminHeader() {
  return `<header class="top"><div class="container">
    ${brand()}
    <span class="badge">لوحة المدرس</span>
    <div class="spacer"></div>
    ${themeBtn()}
    <a class="row" href="#/admin" style="gap:8px"><span class="avatar">${esc((S.user?.full_name || "؟")[0])}</span>
      <span class="small" style="font-weight:700">${esc(S.user?.full_name || "")}</span></a>
    <button class="btn btn-outline btn-sm" onclick="logout()">خروج</button>
  </div></header>`;
}
function adminShell(inner, activeHash) {
  return `${adminHeader()}<main><div class="container"><div class="side">
    <aside class="sidebar">${ADMIN_NAV.filter(([, , p]) => can(p)).map(([h, l]) => `<a href="${h}" class="${activeHash === h ? "active" : ""}">${l}</a>`).join("")}</aside>
    <section class="grow" style="min-width:0">${inner}</section>
  </div></div></main>`;
}
function studentShell(inner) {
  return `${studentHeader()}<main><div class="container">${inner}</div></main>`;
}
function page(title, inner, { pub = false } = {}) {
  document.title = title + " — " + (S.settings.platform_name || "منصتي");
  $("#app").innerHTML = `${pub ? publicHeader() : ""}${inner}`;
}

/* ---------- router ---------- */
const routes = [];
function route(pattern, handler) { routes.push([pattern, handler]); }
function navigate() {
  const hash = location.hash || "#/";
  for (const [pattern, handler] of routes) {
    const re = new RegExp("^" + pattern.replace(/:\w+/g, "([^/]+)") + "$");
    const m = hash.match(re);
    if (m) {
      try { handler(...m.slice(1)); } catch (e) { console.error(e); $("#app").innerHTML = `<main><div class="container"><div class="err">خطأ: ${esc(e.message)}</div></div></main>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = "#/";
}
window.addEventListener("hashchange", navigate);
window.addEventListener("load", navigate);

/* ================= public ================= */
route("/", async () => {
  const grade = Number(localStorage.getItem("mns_grade") || 3);
  const data = await api("catalog.home", { grade });
  S.settings = data.settings;
  const courses = data.courses || [];
  const freeLessons = (data.lessons || []).filter((l) => l.is_free);
  const card = (c) => `<div class="card col" style="gap:10px">
      <div class="row between"><h3>${esc(c.title)}</h3>${c.is_free ? '<span class="badge ok">مجاني</span>' : ""}</div>
      <p class="muted">${esc(c.description || "")}</p>
      <div class="row between" style="margin-top:auto">
        <strong class="mono">${c.is_free ? "مجاني" : money(c.price)}</strong>
        <a class="btn btn-primary btn-sm" href="#/buy/${c.id}">${c.is_free ? "ابدأ الآن" : "اشترك الآن"}</a>
      </div></div>`;
  page("الرئيسية", `<main><div class="container col" style="gap:28px">
    <section class="hero">
      <h1>${esc(S.settings.platform_name)} — ${esc(S.settings.subject)} مع ${esc(S.settings.teacher_name)}</h1>
      <p>حصص مسجلة، ملازم PDF، امتحانات إلكترونية بعد كل حصة، ومتابعة دقيقة لولي الأمر.</p>
      <div class="row wrap" style="margin-top:20px">
        <a class="btn btn-amber" href="#/signup">ابدأ رحلتك الآن</a>
        <a class="btn btn-outline" style="color:#fff;border-color:rgba(255,255,255,.6)" href="#/login">تسجيل الدخول</a>
      </div>
    </section>
    <div class="row wrap" style="gap:10px">
      ${[1, 2, 3].map((g) => `<button class="chip ${g === grade ? "active" : ""}" onclick="setGrade(${g})">الصف ${g === 1 ? "الأول" : g === 2 ? "الثاني" : "الثالث"} الثانوي</button>`).join("")}
    </div>
    <section class="col"><h2>الكورسات</h2>
      <div class="grid g3">${courses.length ? courses.map(card).join("") : '<div class="empty">لا توجد كورسات لهذا الصف بعد.</div>'}</div>
    </section>
    <section class="col"><h2>حصص مجانية للتجربة</h2>
      <div class="grid g3">${freeLessons.length ? freeLessons.map((l) => `<div class="card col"><h4>${esc(l.title)}</h4><p class="muted small">${mmss(l.duration_seconds || 0)} دقيقة</p>
        <a class="btn btn-outline btn-sm" href="#/lesson/${l.id}">مشاهدة</a></div>`).join("") : '<div class="empty">لا توجد حصص مجانية.</div>'}</div>
    </section>
    <footer class="center muted small" style="padding:20px 0">${esc(S.settings.platform_name)} © ${new Date().getFullYear()} — ${esc(S.settings.teacher_name)}${S.settings.support_phone ? " — الدعم: " + esc(S.settings.support_phone) : ""}</footer>
  </div></main>`, { pub: true });
});
window.setGrade = (g) => { localStorage.setItem("mns_grade", g); render(); };

route("/login", () => {
  page("تسجيل الدخول", `<main><div class="container" style="max-width:460px">
    <div class="card col">
      <h2 class="center">تسجيل الدخول</h2>
      <p class="muted center small">يُسمح بتسجيل الدخول من جهاز واحد فقط في نفس الوقت.</p>
      <div id="loginErr"></div>
      <label class="field"><span>رقم هاتف الطالب</span><input class="input mono" id="phone" inputmode="tel" placeholder="01xxxxxxxxx"></label>
      <label class="field"><span>كلمة المرور</span><input class="input" id="password" type="password" placeholder="كلمة المرور"></label>
      <button class="btn btn-primary btn-block" id="doLogin">دخول إلى المنصة</button>
      <div class="row between small"><a href="#/forgot">نسيت كلمة المرور؟</a><a href="#/signup">إنشاء حساب</a></div>
    </div></div></main>`, { pub: true });
  $("#doLogin").onclick = async () => {
    const btn = $("#doLogin"); btn.disabled = true;
    try {
      const r = await api("auth.login", { phone: $("#phone").value, password: $("#password").value, user_agent: navigator.userAgent }, { noLogout: true });
      setSession(r.token, r.user);
      S.settings = (await api("auth.me")).settings;
      location.hash = r.user.role === "student" ? "#/student" : "#/admin";
    } catch (e) {
      if (e.data?.error === "device_locked") {
        const d = e.data.active_device || {};
        $("#loginErr").innerHTML = `<div class="err">الحساب مسجل على جهاز آخر (${esc(d.label || "")}). تواصل مع الدعم لفك الارتباط.</div>`;
      } else $("#loginErr").innerHTML = `<div class="err">${esc(e.message)}</div>`;
    } finally { btn.disabled = false; }
  };
});

route("/signup", () => {
  const govs = ["القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "الشرقية", "المنوفية", "أسيوط", "الغربية", "القليوبية", "البحيرة", "سوهاج", "أسوان", "الأقصر", "بورسعيد", "السويس", "الإسماعيلية", "كفر الشيخ", "بني سويف", "المنيا", "دمياط", "الفيوم", "قنا", "البحر الأحمر", "مطروح", "شمال سيناء", "جنوب سيناء", "الوادي الجديد"];
  page("إنشاء حساب", `<main><div class="container" style="max-width:640px">
    <div class="card col">
      <h2>إنشاء حساب طالب جديد</h2>
      <p class="muted small">أدخل بياناتك بدقة لربط حسابك ومتابعة ولي الأمر.</p>
      <div id="suErr"></div>
      <div class="grid g2">
        <label class="field"><span>الاسم رباعي</span><input class="input" id="full_name" placeholder="مثال: سيف الدين طارق محمد حسن"></label>
        <label class="field"><span>رقم هاتف الطالب</span><input class="input mono" id="phone" inputmode="tel" placeholder="01xxxxxxxxx"></label>
        <label class="field"><span>رقم هاتف ولي الأمر</span><input class="input mono" id="parent_phone" inputmode="tel" placeholder="01xxxxxxxxx"></label>
        <label class="field"><span>المحافظة</span><select id="governorate">${govs.map((g) => `<option>${g}</option>`).join("")}</select></label>
        <label class="field"><span>الصف الدراسي</span><select id="grade"><option value="3">الصف الثالث الثانوي</option><option value="2">الصف الثاني الثانوي</option><option value="1">الصف الأول الثانوي</option></select></label>
        <label class="field"><span>الرقم القومي (للصف الثالث فقط)</span><input class="input mono" id="national_id" inputmode="numeric" placeholder="14 رقماً"></label>
      </div>
      <label class="field"><span>كلمة المرور</span><input class="input" id="password" type="password" placeholder="8 أحرف على الأقل"></label>
      <button class="btn btn-primary btn-block" id="doSignup">إنشاء الحساب</button>
    </div></div></main>`, { pub: true });
  $("#doSignup").onclick = async () => {
    const btn = $("#doSignup"); btn.disabled = true;
    try {
      await api("auth.signup", {
        full_name: $("#full_name").value, phone: $("#phone").value, parent_phone: $("#parent_phone").value,
        governorate: $("#governorate").value, grade: Number($("#grade").value),
        national_id: $("#national_id").value, password: $("#password").value,
      }, { noLogout: true });
      const r = await api("auth.login", { phone: $("#phone").value, password: $("#password").value, user_agent: navigator.userAgent }, { noLogout: true });
      setSession(r.token, r.user);
      S.settings = (await api("auth.me")).settings;
      toast("تم إنشاء الحساب");
      location.hash = "#/student";
    } catch (e) { $("#suErr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    finally { btn.disabled = false; }
  };
});

route("/forgot", () => {
  page("استعادة كلمة المرور", `<main><div class="container" style="max-width:460px">
    <div class="card col">
      <h2>استعادة كلمة المرور</h2>
      <p class="muted small">اطلب كود إعادة التعيين من المدرس، ثم اكتبه هنا مع كلمة المرور الجديدة.</p>
      <div id="fgMsg"></div>
      <label class="field"><span>رقم هاتف الطالب</span><input class="input mono" id="phone" inputmode="tel" placeholder="01xxxxxxxxx"></label>
      <button class="btn btn-outline btn-block" id="reqBtn">اطلب كود إعادة التعيين</button>
      <hr style="border:none;border-top:1px solid var(--outline);margin:8px 0">
      <label class="field"><span>الكود</span><input class="input mono" id="code" placeholder="الكود من المدرس"></label>
      <label class="field"><span>كلمة المرور الجديدة</span><input class="input" id="new_password" type="password"></label>
      <button class="btn btn-primary btn-block" id="resetBtn">حفظ كلمة المرور</button>
    </div></div></main>`, { pub: true });
  $("#reqBtn").onclick = async () => {
    try { const r = await api("auth.request_reset", { phone: $("#phone").value }, { noLogout: true }); $("#fgMsg").innerHTML = `<div class="okbox">${esc(r.message)}</div>`; }
    catch (e) { $("#fgMsg").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
  $("#resetBtn").onclick = async () => {
    try {
      await api("auth.reset_with_code", { phone: $("#phone").value, code: $("#code").value, new_password: $("#new_password").value }, { noLogout: true });
      toast("تم تغيير كلمة المرور"); location.hash = "#/login";
    } catch (e) { $("#fgMsg").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
});

/* ================= student ================= */
function guardStudent() {
  if (!S.user) { location.hash = "#/login"; return false; }
  if (S.user.role !== "student") { location.hash = "#/admin"; return false; }
  return true;
}

route("/student", async () => {
  if (!guardStudent()) return;
  const data = await api("catalog.home", { grade: S.user.grade });
  S.settings = data.settings;
  const me = data.me || { enrollments: [], attempts: [], lessons: [], doneLessons: [] };
  const now = Date.now();
  const live = (me.enrollments || []).filter((e) => !e.expires_at || new Date(e.expires_at) > now);
  const myCourseIds = new Set(live.filter((e) => e.target_type === "course").map((e) => e.target_id));
  const gradeWide = live.some((e) => e.target_type === "grade");
  const courses = (data.courses || []).filter((c) => gradeWide || myCourseIds.has(c.id));
  const doneLessons = new Set(me.doneLessons || []);
  const totalLessons = (me.lessons || []).length;
  const pending = (me.attempts || []).filter((a) => a.status === "submitted");
  const graded = (me.attempts || []).filter((a) => a.status === "graded");
  const avg = graded.length ? Math.round(graded.reduce((s, a) => s + ((Number(a.auto_score) + Number(a.essay_score || 0)) / Math.max(1, Number(a.max_score))) * 100, 0) / graded.length) : 0;
  const payments = await api("payments.mine").catch(() => ({ payments: [] }));
  const pendingPay = (payments.payments || []).filter((p) => p.status === "pending");
  page("الرئيسية", studentShell(`
    <div class="col" style="gap:20px">
      <div class="row between wrap">
        <div><h1>أهلاً ${esc((S.user.full_name || "").split(" ")[0])}</h1>
          <p class="muted">الصف ${S.user.grade === 3 ? "الثالث" : S.user.grade === 2 ? "الثاني" : "الأول"} الثانوي • ${esc(S.settings.subject)}</p></div>
        <a class="btn btn-outline btn-sm" href="#/student/account">حسابي</a>
      </div>
      <div class="grid g3">
        <div class="stat"><div class="k">${doneLessons.size} / ${totalLessons}</div><div class="l">حصص مكتملة</div></div>
        <div class="stat"><div class="k">${avg}%</div><div class="l">متوسط الامتحانات</div></div>
        <div class="stat"><div class="k">${live.length}</div><div class="l">اشتراكات مفعلة</div></div>
      </div>
      ${pendingPay.length ? `<div class="card"><div class="row between"><strong>طلب دفع قيد المراجعة</strong><span class="badge warn">قيد المراجعة</span></div>
        <p class="muted small">${money(pendingPay[0].amount)} — جارٍ التأكيد من المدرس.</p></div>` : ""}
      <div class="col"><h2>كورساتي</h2>
        ${courses.length ? `<div class="grid g2">${courses.map((c) => {
          const cl = (data.lessons || []).filter((l) => l.course_id === c.id);
          const done = cl.filter((l) => doneLessons.has(l.id)).length;
          const pct = cl.length ? Math.round((done / cl.length) * 100) : 0;
          return `<div class="card col" style="gap:8px"><h3>${esc(c.title)}</h3>
            <div class="progress"><i style="width:${pct}%"></i></div>
            <p class="muted small">تمت مشاهدة ${done} من ${cl.length} حصة (${pct}%)</p>
            <a class="btn btn-primary btn-sm" href="#/course/${c.id}">متابعة المذاكرة</a></div>`;
        }).join("")}</div>` : `<div class="empty">لا يوجد اشتراك مفعل. <a href="#/">تصفح الكورسات</a></div>`}
      </div>
    </div>`));
});

route("/course/:id", async (id) => {
  if (!guardStudent()) return;
  const data = await api("catalog.course", { course_id: id });
  const c = data.course;
  page(c.title, studentShell(`
    <div class="col">
      <div class="row between wrap"><div><h1>${esc(c.title)}</h1><p class="muted">${esc(c.description || "")}</p></div>
        <a class="btn btn-outline btn-sm" href="#/student">رجوع</a></div>
      <div class="list">${(data.lessons || []).map((l) => `
        <div class="item ${l.unlocked ? "" : "locked"}">
          <div class="grow"><div class="t">${esc(l.title)}</div>
            <div class="muted small">${l.duration_seconds ? mmss(l.duration_seconds) + " دقيقة" : ""}${l.is_free ? " • مجاني" : ""}${l.unlocked ? "" : " • مغلق"}</div></div>
          ${l.unlocked ? `<a class="btn btn-primary btn-sm" href="#/lesson/${l.id}">مشاهدة</a>`
            : `<span class="badge warn">${l.lock_reason === "locked_exam" ? "يتطلب اجتياز امتحان الحصة السابقة" : "غير مشترك"}</span>`}
        </div>`).join("") || '<div class="empty">لا توجد حصص بعد.</div>'}</div>
    </div>`));
});

route("/lesson/:id", async (id) => {
  if (!guardStudent()) return;
  let data;
  try { data = await api("catalog.lesson", { lesson_id: id }); }
  catch (e) {
    page("الحصة", studentShell(`<div class="card"><div class="err">${esc(e.message)}</div><a class="btn btn-outline" style="margin-top:12px" href="#/student">رجوع</a></div>`));
    return;
  }
  const l = data.lesson;
  const provider = l.video_provider;
  const ref = l.video_ref || "";
  const embed = provider === "youtube"
    ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(ref)}?rel=0&modestbranding=1&playsinline=1&fs=0&enablejsapi=1" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`
    : provider === "url" ? `<video src="${esc(ref)}" controls style="width:100%;height:100%"></video>`
    : `<div class="empty" style="color:#fff">لا يوجد فيديو لهذه الحصة.</div>`;
  page(l.title, studentShell(`
    <div class="col">
      <div class="row between wrap"><h1>${esc(l.title)}</h1><a class="btn btn-outline btn-sm" href="#/course/${l.course_id}">رجوع للكورس</a></div>
      <div class="player" id="player">${embed}<div class="watermark">${esc(S.user.full_name)} • ${esc(S.user.phone)}</div></div>
      <div class="row wrap small muted">
        <span>${l.duration_seconds ? mmss(l.duration_seconds) : ""}</span>
        ${data.view_limit ? `<span>• المشاهدات: ${data.views} / ${data.view_limit}</span>` : ""}
      </div>
      <div class="grid g2">
        <div class="card col"><h3>ملفات الحصة</h3>
          ${(data.files || []).length ? `<div class="list">${data.files.map((f) => `<div class="item"><div class="grow"><div class="t">${esc(f.name)}</div>
            <div class="muted small">${f.size_bytes ? Math.round(f.size_bytes / 1024) + " كيلوبايت" : ""}</div></div>
            <a class="btn btn-outline btn-sm" href="${esc(f.url)}" target="_blank" rel="noopener">تحميل</a></div>`).join("")}</div>`
            : '<p class="muted small">لا توجد ملفات مرفقة.</p>'}</div>
        <div class="card col"><h3>الخطوة التالية</h3>
          ${data.exam ? `<p class="muted small">${esc(data.exam.title)} — ${data.exam.duration_minutes} دقيقة، النجاح ${data.exam.pass_percent}% لفتح الحصة التالية.</p>
            <a class="btn btn-primary" href="#/exam/${data.exam.id}">الانتقال إلى الامتحان</a>` : '<p class="muted small">لا يوجد امتحان مرتبط بهذه الحصة.</p>'}</div>
      </div>
      <div class="card col"><h3>اسأل المدرس</h3>
        <div id="qaList" class="list">${(data.questions || []).map((q) => `<div class="item col" style="align-items:stretch">
          <div><strong class="small">سؤالك:</strong> <span class="small">${esc(q.text)}</span></div>
          ${q.answer ? `<div class="okbox small">رد المدرس: ${esc(q.answer)}</div>` : '<span class="badge warn">بانتظار الرد</span>'}</div>`).join("") || '<p class="muted small">لا توجد أسئلة بعد.</p>'}</div>
        <textarea id="qaText" rows="2" placeholder="اكتب سؤالك عن الحصة..."></textarea>
        <button class="btn btn-outline btn-sm" id="qaSend" style="align-self:flex-start">إرسال السؤال</button>
      </div>
    </div>`));
  api("lesson.view", { lesson_id: id }).catch(() => {});
  $("#qaSend").onclick = async () => {
    const t = $("#qaText").value.trim();
    if (t.length < 3) return toast("اكتب سؤالك");
    try { await api("lesson.ask", { lesson_id: id, text: t }); toast("تم إرسال سؤالك"); render(); }
    catch (e) { toast(e.message); }
  };
});

window.render = () => navigate();

route("/exam/:id", async (id) => {
  if (!guardStudent()) return;
  const data = await api("exam.get", { exam_id: id });
  const ex = data.exam;
  if (!data.attempts_left && !(data.attempts || []).some((a) => a.status === "in_progress")) {
    page(ex.title, studentShell(`<div class="card"><div class="err">استنفدت المحاولات المسموح بها. تواصل مع المدرس لفتح الامتحان.</div>
      <a class="btn btn-outline" style="margin-top:12px" href="#/student">رجوع</a></div>`));
    return;
  }
  page(ex.title, studentShell(`
    <div class="col">
      <div class="row between wrap"><h1>${esc(ex.title)}</h1><span class="badge">المحاولات المتبقية: ${data.attempts_left}</span></div>
      <div id="examBody"></div>
    </div>`));
  let started = (data.attempts || []).find((a) => a.status === "in_progress");
  const startExam = async () => {
    const r = await api("exam.start", { exam_id: id });
    started = r.attempt;
    paint();
  };
  function paint() {
    $("#examBody").innerHTML = `
      <div class="card col">
        <p class="muted small">المدة ${ex.duration_minutes} دقيقة • النجاح ${ex.pass_percent}% • ${ex.max_attempts} محاولات كحد أقصى</p>
        ${started ? `<div id="timer" class="badge amber">—</div>
          ${(data.questions || []).map((q, i) => `<div class="card flat col" style="gap:8px">
            <strong>السؤال ${i + 1} • ${q.type === "mcq" ? "اختيار من متعدد" : "مقالي (تصحيح يدوي)"} (${q.points} درجة)</strong>
            <p>${esc(q.text)}</p>
            ${q.type === "mcq" ? q.options.map((o) => `<label class="row" style="gap:8px"><input type="radio" name="q_${q.id}" value="${o.id}"> ${esc(o.text)}</label>`).join("")
              : `<textarea rows="4" id="essay_${q.id}" placeholder="اكتب إجابتك..."></textarea>`}
          </div>`).join("")}
          <button class="btn btn-primary" id="submitExam">تسليم الامتحان الآن</button>`
          : `<button class="btn btn-primary" id="startExam">ابدأ الامتحان</button>`}
      </div>`;
    if (!started) { $("#startExam").onclick = () => startExam().catch((e) => toast(e.message)); return; }
    const deadline = new Date(started.started_at).getTime() + ex.duration_minutes * 60000;
    const tick = () => {
      const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      const el = $("#timer"); if (!el) return;
      el.textContent = `الوقت المتبقي ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      if (left <= 0) { clearInterval(window._examTimer); submit(true); }
    };
    clearInterval(window._examTimer);
    window._examTimer = setInterval(tick, 1000); tick();
    $("#submitExam").onclick = () => submit(false);
  }
  async function submit(auto) {
    const answers = (data.questions || []).map((q) => q.type === "mcq"
      ? { question_id: q.id, option_id: ($(`input[name="q_${q.id}"]:checked`) || {}).value || null }
      : { question_id: q.id, text: ($(`#essay_${q.id}`) || {}).value || "" });
    try {
      const r = await api("exam.submit", { attempt_id: started.id, answers });
      clearInterval(window._examTimer);
      toast(auto ? "انتهى الوقت وتم التسليم" : r.awaiting_manual ? "تم التسليم، في انتظار تصحيح المقالي" : `تم التسليم — درجتك ${r.auto_score}`);
      location.hash = "#/student/results";
    } catch (e) { toast(e.message); }
  }
  paint();
});

route("/buy/:courseId", async (courseId) => {
  const data = await api("catalog.home", { grade: S.user?.grade || Number(localStorage.getItem("mns_grade") || 3) });
  S.settings = data.settings;
  const course = (data.courses || []).find((c) => c.id === courseId);
  if (!course) { page("الشراء", `<main><div class="container"><div class="err">المحتوى غير موجود</div></div></main>`, { pub: true }); return; }
  const methods = [
    ["instapay", "إنستاباي", S.settings.instapay],
    ["vodafone", "فودافون كاش", S.settings.vodafone_cash],
    ["fawry", "فوري", `كود الخدمة ${S.settings.fawry_service_code || ""}`],
    ["code", "كود تفعيل", "اكتب الكود اللي معاك"],
  ];
  const inner = `
    <div class="col">
      <h1>الشراء والدفع</h1>
      <div class="card row between"><div><strong>${esc(course.title)}</strong><div class="muted small">${esc(course.description || "")}</div></div><strong class="mono">${money(course.price)}</strong></div>
      <div class="card col"><h3>اختر وسيلة الدفع</h3>
        <div class="row wrap" style="gap:8px">${methods.map(([m, label, hint], i) => `<button class="chip ${i === 0 ? "active" : ""}" data-m="${m}">${label}</button>`).join("")}</div>
        <div id="payDetail" class="col" style="gap:10px"></div>
      </div>
      <div id="payMsg"></div>
    </div>`;
  if (!S.user) { page("الشراء والدفع", `<main><div class="container" style="max-width:720px">${inner}</div></main>`, { pub: true }); }
  else page("الشراء والدفع", studentShell(inner));
  let method = "instapay";
  const detail = () => {
    const m = methods.find((x) => x[0] === method);
    const box = $("#payDetail");
    if (method === "code") {
      box.innerHTML = `<label class="field"><span>كود التفعيل</span><input class="input mono" id="codeVal"></label>
        <button class="btn btn-primary" id="redeem">تفعيل الكود</button>`;
      $("#redeem").onclick = async () => {
        if (!S.user) return location.hash = "#/login";
        try { await api("code.redeem", { code: $("#codeVal").value }); toast("تم التفعيل"); location.hash = "#/student"; }
        catch (e) { $("#payMsg").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
      };
      return;
    }
    box.innerHTML = `<p class="muted small">حوّل ${money(course.price)} إلى: <strong class="mono">${esc(m[2] || "")}</strong></p>
      <label class="field"><span>رقم المحفظة المحوّل منها</span><input class="input mono" id="wallet" placeholder="01xxxxxxxxx"></label>
      ${method === "fawry" ? `<label class="field"><span>الرقم المرجعي (إن وجد)</span><input class="input mono" id="reference"></label>` : ""}
      <label class="field"><span>صورة الإيصال (JPG أو PNG)</span><input class="input" type="file" id="receipt" accept="image/*"></label>
      <button class="btn btn-primary" id="sendPay">إرسال طلب الدفع للمراجعة</button>`;
    $("#sendPay").onclick = async () => {
      if (!S.user) return location.hash = "#/login";
      const btn = $("#sendPay"); btn.disabled = true;
      try {
        let path = null;
        const f = $("#receipt").files[0];
        if (f) {
          if (f.size > 5 * 1024 * 1024) throw new Error("حجم الصورة أكبر من 5 ميجابايت");
          const up = await api("file.signed_upload", { kind: "receipt", filename: f.name });
          const res = await fetch(`${CFG.storage}/object/upload/sign/${up.bucket}/${up.path}?token=${encodeURIComponent(up.token)}`, {
            method: "PUT", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f,
          });
          if (!res.ok) throw new Error("تعذر رفع الإيصال");
          path = up.path;
        }
        await api("payment.create", {
          target_type: "course", target_id: course.id, method,
          amount: course.price, sender_wallet: ($("#wallet") || {}).value || "",
          reference: ($("#reference") || {}).value || "", receipt_path: path,
        });
        $("#payMsg").innerHTML = `<div class="okbox">تم إرسال الطلب، هيتم تفعيل المحتوى بعد مراجعة المدرس.</div>`;
        toast("تم إرسال طلب الدفع");
      } catch (e) { $("#payMsg").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
      finally { btn.disabled = false; }
    };
  };
  document.querySelectorAll(".chip[data-m]").forEach((b) => b.onclick = () => {
    document.querySelectorAll(".chip[data-m]").forEach((x) => x.classList.remove("active"));
    b.classList.add("active"); method = b.dataset.m; detail();
  });
  detail();
});

route("/student/results", async () => {
  if (!guardStudent()) return;
  const data = await api("results.list");
  page("النتائج والدرجات", studentShell(`
    <div class="col"><h1>النتائج والدرجات</h1>
      <div class="grid g3">
        <div class="stat"><div class="k">${data.average}%</div><div class="l">المعدل التراكمي</div></div>
        <div class="stat"><div class="k">${data.points}</div><div class="l">نقاط لوحة الشرف</div></div>
        <div class="stat"><div class="k">${(data.attempts || []).length}</div><div class="l">محاولات مسجلة</div></div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>الاختبار</th><th>النوع</th><th>التاريخ</th><th>الدرجة</th><th>الحالة</th></tr></thead><tbody>
      ${(data.attempts || []).map((a) => `<tr><td>${esc(a.exams?.title || "")}</td><td>${a.exams?.kind === "homework" ? "واجب" : "امتحان"}</td>
        <td class="small">${dOnly(a.submitted_at)}</td>
        <td class="mono">${a.status === "graded" ? `${Number(a.auto_score) + Number(a.essay_score || 0)} / ${a.max_score}` : `${a.auto_score} / ${a.max_score} + مقالي`}</td>
        <td>${a.status === "graded" ? '<span class="badge ok">تم التصحيح</span>' : a.status === "submitted" ? '<span class="badge warn">بانتظار التصحيح اليدوي</span>' : `<span class="badge">${esc(a.status)}</span>`}</td></tr>`).join("") || '<tr><td colspan="5" class="center muted">لا توجد نتائج بعد</td></tr>'}
      </tbody></table></div>
    </div>`));
});

route("/student/leaderboard", async () => {
  if (!guardStudent()) return;
  const data = await api("leaderboard.get", { grade: S.user.grade });
  page("لوحة الشرف", studentShell(`
    <div class="col"><h1>لوحة الشرف — الصف ${S.user.grade === 3 ? "الثالث" : S.user.grade === 2 ? "الثاني" : "الأول"} الثانوي</h1>
      ${data.mine ? `<div class="card row between"><span>ترتيبك الحالي</span><strong>المركز #${data.mine.rank} • ${data.mine.points} نقطة</strong></div>` : ""}
      <div class="table-wrap"><table><thead><tr><th>#</th><th>الطالب</th><th>المحافظة</th><th>النقاط</th></tr></thead><tbody>
        ${(data.top || []).map((r) => `<tr ${r.me ? 'style="background:var(--surface-2)"' : ""}><td class="mono">${r.rank}</td><td>${esc(r.name)}${r.me ? " (أنت)" : ""}</td><td class="small">${esc(r.governorate || "")}</td><td class="mono">${r.points}</td></tr>`).join("") || '<tr><td colspan="4" class="center muted">لا توجد نتائج بعد</td></tr>'}
      </tbody></table></div>
    </div>`));
});

route("/student/notes", async () => {
  if (!guardStudent()) return;
  const data = await api("notes.list", { grade: S.user.grade });
  page("المذكرات", studentShell(`
    <div class="col"><h1>المذكرات المطبوعة</h1>
      <div class="grid g2">${(data.products || []).map((p) => `<div class="card col"><h3>${esc(p.title)}</h3>
        <p class="muted small">${esc(p.description || "")}${p.pages ? " • " + p.pages + " صفحة" : ""}</p>
        <div class="row between"><strong class="mono">${money(p.price)}</strong><span class="muted small">+ شحن ${money(p.shipping)}</span></div>
        <button class="btn btn-primary btn-sm" onclick="orderNote('${p.id}')">طلب المذكرة</button></div>`).join("") || '<div class="empty">لا توجد مذكرات لهذا الصف.</div>'}</div>
      <h2>حالة طلباتي</h2>
      <div class="table-wrap"><table><thead><tr><th>رقم الطلب</th><th>المذكرة</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>
        ${(data.orders || []).map((o) => `<tr><td class="mono">${esc(o.order_no)}</td><td>${esc(o.note_products?.title || "")}</td><td class="mono">${money(o.total)}</td>
          <td><span class="badge ${o.status === "delivered" ? "ok" : "warn"}">${o.status === "preparing" ? "قيد التجهيز" : o.status === "shipped" ? "تم الشحن" : o.status === "delivered" ? "تم التسليم" : "ملغي"}</span></td></tr>`).join("") || '<tr><td colspan="4" class="center muted">لا توجد طلبات</td></tr>'}
      </tbody></table></div>
    </div>`));
});
window.orderNote = async (id) => {
  const address = prompt("اكتب العنوان بالتفصيل (المحافظة: " + (S.user.governorate || "") + ")");
  if (!address) return;
  try { await api("notes.order", { product_id: id, address, governorate: S.user.governorate }); toast("تم إرسال الطلب"); render(); }
  catch (e) { toast(e.message); }
};

route("/student/account", async () => {
  if (!guardStudent()) return;
  const me = await api("auth.me");
  const notes = await api("notifications.list").catch(() => ({ notifications: [] }));
  page("حسابي", studentShell(`
    <div class="col">
      <h1>بيانات الطالب</h1>
      <div class="card col">
        <div class="grid g2">
          <div><span class="muted small">الاسم الكامل</span><div>${esc(me.user.full_name)}</div></div>
          <div><span class="muted small">الصف الدراسي</span><div>الصف ${me.user.grade}</div></div>
          <div><span class="muted small">هاتف الطالب</span><div class="mono">${esc(me.user.phone)}</div></div>
          <div><span class="muted small">هاتف ولي الأمر</span><div class="mono">${esc(me.user.parent_phone || "")}</div></div>
          <div><span class="muted small">المحافظة</span><div>${esc(me.user.governorate || "")}</div></div>
          <div><span class="muted small">الرقم القومي</span><div class="mono">محفوظ ومشفر</div></div>
        </div>
        <div class="row" style="gap:8px;margin-top:8px"><span class="badge ok">جهاز نشط واحد</span>
          <button class="btn btn-outline btn-sm" onclick="logout()">تسجيل الخروج من هذا الجهاز</button></div>
      </div>
      <h2>الإشعارات</h2>
      <div class="list">${(notes.notifications || []).map((n) => `<div class="item"><div class="grow"><div class="t">${esc(n.title)}</div>
        <div class="muted small">${esc(n.body || "")}</div></div><span class="muted small">${dOnly(n.created_at)}</span></div>`).join("") || '<div class="empty">لا توجد إشعارات</div>'}</div>
    </div>`));
  api("notifications.read").catch(() => {});
});

/* ================= admin ================= */
function guardStaff() {
  if (!S.user) { location.hash = "#/login"; return false; }
  if (S.user.role === "student") { location.hash = "#/student"; return false; }
  return true;
}
const statusBadge = (s) => s === "approved" ? '<span class="badge ok">مقبول</span>' : s === "rejected" ? '<span class="badge err">مرفوض</span>' : '<span class="badge warn">قيد المراجعة</span>';

route("/admin", async () => {
  if (!guardStaff()) return;
  const d = await api("admin.stats");
  page("الإحصائيات", adminShell(`
    <div class="col"><h1>لوحة الإحصائيات</h1>
      <div class="grid g4">
        <div class="stat"><div class="k">${d.students}</div><div class="l">إجمالي الطلاب</div></div>
        <div class="stat"><div class="k">${money(d.revenue)}</div><div class="l">إيرادات الشهر</div></div>
        <div class="stat"><div class="k">${d.pending}</div><div class="l">طلبات دفع معلقة</div></div>
        <div class="stat"><div class="k">${d.essays}</div><div class="l">أسئلة مقالية للتصحيح</div></div>
      </div>
      <div class="card col"><h3>توزيع الطلاب</h3>
        ${[3, 2, 1].map((g) => { const n = d.byGrade[g] || 0; const pct = d.students ? Math.round((n / d.students) * 100) : 0;
          return `<div><div class="row between small"><span>الصف ${g}</span><span>${n} طالب (${pct}%)</span></div><div class="progress"><i style="width:${pct}%"></i></div></div>`; }).join("")}
      </div>
      <div class="card col"><h3>آخر النشاطات</h3>
        <div class="list">${(d.recent || []).map((r) => `<div class="item"><span class="small grow">${esc(r.action)}</span><span class="muted small">${dt(r.created_at)}</span></div>`).join("") || '<p class="muted small">لا يوجد نشاط بعد</p>'}</div>
      </div></div>`, "#/admin"));
});

route("/admin/payments", async () => {
  if (!guardStaff()) return;
  if (!can("payments")) return page("طلبات الدفع", adminShell('<div class="err">لا تملك صلاحية مراجعة المدفوعات</div>', "#/admin/payments"));
  const d = await api("admin.payments.list", { status: "pending" });
  page("طلبات الدفع", adminShell(`
    <div class="col"><h1>مراجعة طلبات الدفع</h1>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المحتوى</th><th>الوسيلة</th><th>المبلغ</th><th>الإيصال</th><th>القرار</th></tr></thead><tbody>
      ${(d.payments || []).map((p) => `<tr>
        <td>${esc(p.users?.full_name || "")}<div class="muted small mono">${esc(p.users?.phone || "")}</div></td>
        <td class="small">${esc(p.target_type)}</td>
        <td class="small">${p.method === "instapay" ? "إنستاباي" : p.method === "vodafone" ? "فودافون كاش" : p.method === "fawry" ? "فوري" : "كود"}<div class="muted small mono">${esc(p.sender_wallet || p.reference || "")}</div></td>
        <td class="mono">${money(p.amount)}</td>
        <td>${p.receipt_url ? `<a class="btn btn-outline btn-sm" href="${esc(p.receipt_url)}" target="_blank" rel="noopener">عرض</a>` : '<span class="muted small">—</span>'}</td>
        <td><div class="row" style="gap:6px"><button class="btn btn-primary btn-sm" onclick="reviewPay('${p.id}','approve')">قبول</button>
          <button class="btn btn-danger btn-sm" onclick="reviewPay('${p.id}','reject')">رفض</button></div></td></tr>`).join("") || '<tr><td colspan="6" class="center muted">لا توجد طلبات معلقة</td></tr>'}
      </tbody></table></div></div>`, "#/admin/payments"));
});
window.reviewPay = async (id, decision) => {
  let reason = "";
  if (decision === "reject") { reason = prompt("سبب الرفض") || "بدون سبب"; }
  try { await api("admin.payment.review", { payment_id: id, decision, reason }); toast("تم"); render(); }
  catch (e) { toast(e.message); }
};

route("/admin/settings", async () => {
  if (!guardStaff()) return;
  if (!can("settings")) return page("الإعدادات", adminShell('<div class="err">لا تملك صلاحية الإعدادات</div>', "#/admin/settings"));
  const d = await api("admin.settings.get");
  const s = d.settings || {};
  page("الإعدادات", adminShell(`
    <div class="col"><h1>إعدادات المنصة والمدرس والدفع</h1>
      <div class="card col">
        <div class="grid g2">
          <label class="field"><span>اسم المنصة</span><input class="input" id="platform_name" value="${esc(s.platform_name || "")}"></label>
          <label class="field"><span>اسم المدرس</span><input class="input" id="teacher_name" value="${esc(s.teacher_name || "")}"></label>
          <label class="field"><span>المادة الدراسية</span><input class="input" id="subject" value="${esc(s.subject || "")}"></label>
          <label class="field"><span>رقم الدعم</span><input class="input mono" id="support_phone" value="${esc(s.support_phone || "")}"></label>
          <label class="field"><span>رقم فودافون كاش</span><input class="input mono" id="vodafone_cash" value="${esc(s.vodafone_cash || "")}"></label>
          <label class="field"><span>عنوان إنستاباي</span><input class="input mono" id="instapay" value="${esc(s.instapay || "")}"></label>
          <label class="field"><span>كود خدمة فوري</span><input class="input mono" id="fawry_service_code" value="${esc(s.fawry_service_code || "")}"></label>
        </div>
        <button class="btn btn-primary" id="saveSettings">حفظ الإعدادات</button>
      </div></div>`, "#/admin/settings"));
  $("#saveSettings").onclick = async () => {
    const payload = {};
    ["platform_name", "teacher_name", "subject", "support_phone", "vodafone_cash", "instapay", "fawry_service_code"].forEach((k) => payload[k] = $(`#${k}`).value);
    try { await api("admin.settings.update", { settings: payload }); toast("تم الحفظ"); }
    catch (e) { toast(e.message); }
  };
});

route("/admin/content", async () => {
  if (!guardStaff()) return;
  if (!can("content")) return page("المحتوى", adminShell('<div class="err">لا تملك صلاحية المحتوى</div>', "#/admin/content"));
  const grade = Number(localStorage.getItem("mns_admin_grade") || 3);
  const d = await api("admin.courses.list", { grade });
  const lessonsOf = (id) => (d.lessons || []).filter((l) => l.course_id === id).sort((a, b) => a.sort - b.sort);
  page("الكورسات والحصص", adminShell(`
    <div class="col"><div class="row between wrap"><h1>الكورسات والحصص</h1>
      <div class="row" style="gap:6px">${[3, 2, 1].map((g) => `<button class="chip ${g === grade ? "active" : ""}" onclick="adminGrade(${g})">الصف ${g}</button>`).join("")}</div></div>
      <button class="btn btn-primary btn-sm" style="align-self:flex-start" onclick="editCourse()">إضافة كورس / حصة</button>
      <div class="table-wrap"><table><thead><tr><th>العنوان</th><th>النوع</th><th>السعر</th><th>الحصص</th><th>إجراء</th></tr></thead><tbody>
      ${(d.courses || []).map((c) => `<tr><td>${esc(c.title)}<div class="muted small">${esc(c.description || "")}</div></td>
        <td class="small">${c.kind === "month" ? "شهر" : c.kind === "course" ? "كورس" : "حصة"}</td>
        <td class="mono">${c.is_free ? "مجاني" : money(c.price)}</td>
        <td class="small">${lessonsOf(c.id).length}</td>
        <td><div class="row" style="gap:6px"><button class="btn btn-outline btn-sm" onclick='editCourse(${JSON.stringify(c).replace(/'/g, "&#39;")})'>تعديل</button>
          <button class="btn btn-outline btn-sm" onclick="addLesson('${c.id}')">+ حصة</button></div></td></tr>`).join("") || '<tr><td colspan="5" class="center muted">لا توجد كورسات</td></tr>'}
      </tbody></table></div>
      <div class="card col"><h3>الحصص</h3>
        <div class="list">${(d.courses || []).flatMap((c) => lessonsOf(c.id).map((l) => `<div class="item"><div class="grow"><div class="t">${esc(l.title)}</div>
          <div class="muted small">${esc(c.title)} • ترتيب ${l.sort} • ${l.is_published ? "منشورة" : "مسودة"}</div></div>
          <button class="btn btn-outline btn-sm" onclick='editLesson(${JSON.stringify(l).replace(/'/g, "&#39;")})'>تعديل</button></div>`)).join("") || '<p class="muted small">لا توجد حصص</p>'}</div>
      </div></div>`, "#/admin/content"));
});
window.adminGrade = (g) => { localStorage.setItem("mns_admin_grade", g); render(); };
window.editCourse = (c = null) => {
  const grade = Number(localStorage.getItem("mns_admin_grade") || 3);
  openModal(`<h3>${c ? "تعديل كورس" : "كورس جديد"}</h3>
    <label class="field"><span>العنوان</span><input class="input" id="c_title" value="${esc(c?.title || "")}"></label>
    <label class="field"><span>الوصف</span><textarea id="c_desc" rows="2">${esc(c?.description || "")}</textarea></label>
    <div class="grid g2">
      <label class="field"><span>النوع</span><select id="c_kind"><option value="month" ${c?.kind === "month" ? "selected" : ""}>شهر</option><option value="course" ${c?.kind === "course" ? "selected" : ""}>كورس</option><option value="lesson" ${c?.kind === "lesson" ? "selected" : ""}>حصة منفردة</option></select></label>
      <label class="field"><span>السعر</span><input class="input mono" id="c_price" type="number" value="${c?.price ?? 0}"></label>
      <label class="field"><span>مدة الإتاحة (أيام)</span><input class="input mono" id="c_days" type="number" value="${c?.access_days ?? 30}"></label>
      <label class="field"><span>مجاني؟</span><select id="c_free"><option value="0" ${!c?.is_free ? "selected" : ""}>مدفوع</option><option value="1" ${c?.is_free ? "selected" : ""}>مجاني</option></select></label>
    </div>
    <button class="btn btn-primary btn-block" id="c_save">حفظ</button>`);
  $("#c_save").onclick = async () => {
    try {
      await api("admin.course.upsert", { course: { id: c?.id, grade, title: $("#c_title").value, description: $("#c_desc").value,
        kind: $("#c_kind").value, price: Number($("#c_price").value), access_days: Number($("#c_days").value), is_free: $("#c_free").value === "1" } });
      closeModal(); toast("تم الحفظ"); render();
    } catch (e) { toast(e.message); }
  };
};
window.addLesson = (courseId) => editLesson(null, courseId);
window.editLesson = (l = null, courseId = null) => {
  openModal(`<h3>${l ? "تعديل حصة" : "حصة جديدة"}</h3>
    <label class="field"><span>عنوان الحصة</span><input class="input" id="l_title" value="${esc(l?.title || "")}"></label>
    <div class="grid g2">
      <label class="field"><span>الترتيب</span><input class="input mono" id="l_sort" type="number" value="${l?.sort ?? 1}"></label>
      <label class="field"><span>المدة (دقائق)</span><input class="input mono" id="l_dur" type="number" value="${l?.duration_seconds ? Math.round(l.duration_seconds / 60) : 45}"></label>
      <label class="field"><span>نوع الفيديو</span><select id="l_provider"><option value="youtube" ${l?.video_provider === "youtube" ? "selected" : ""}>يوتيوب غير مدرج</option><option value="url" ${l?.video_provider === "url" ? "selected" : ""}>رابط مباشر</option><option value="none" ${l?.video_provider === "none" ? "selected" : ""}>بدون فيديو</option></select></label>
      <label class="field"><span>حد المشاهدة (اختياري)</span><input class="input mono" id="l_limit" type="number" value="${l?.view_limit ?? ""}"></label>
    </div>
    <label class="field"><span>معرّف أو رابط الفيديو</span><input class="input mono" id="l_ref" value="${esc(l?.video_ref || "")}" placeholder="مثال: aqz-KE-bpKQ"></label>
    <label class="field"><span>مجانية؟</span><select id="l_free"><option value="0" ${!l?.is_free ? "selected" : ""}>مدفوعة</option><option value="1" ${l?.is_free ? "selected" : ""}>مجانية</option></select></label>
    <button class="btn btn-primary btn-block" id="l_save">حفظ</button>`);
  $("#l_save").onclick = async () => {
    try {
      await api("admin.lesson.upsert", { lesson: { id: l?.id, course_id: courseId || l?.course_id, title: $("#l_title").value,
        sort: Number($("#l_sort").value), duration_seconds: Number($("#l_dur").value) * 60,
        video_provider: $("#l_provider").value, video_ref: $("#l_ref").value,
        view_limit: $("#l_limit").value ? Number($("#l_limit").value) : null, is_free: $("#l_free").value === "1" } });
      closeModal(); toast("تم الحفظ"); render();
    } catch (e) { toast(e.message); }
  };
};
function openModal(html) {
  const el = document.createElement("div");
  el.className = "modal"; el.id = "modal";
  el.innerHTML = `<div class="card col">${html}<button class="btn btn-ghost btn-sm" onclick="closeModal()">إلغاء</button></div>`;
  document.body.appendChild(el);
}
window.closeModal = () => { const m = $("#modal"); if (m) m.remove(); };
