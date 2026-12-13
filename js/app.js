// js/app.js
import { db, APP_CONFIG, PROGRAMS_LIST } from "./firebase-config.js";
import { initAuthHandlers } from "./auth.js";
import { loadSchedules, renderScheduleList, addScheduleEntry } from "./schedule.js";
import { initGpaCalculator, updateHomeProgress } from "./gpa.js";
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  doc,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let currentUserCtx = null;
let cachedSchedules = [];
let selectedCourseId = null;

// تسجيل Service Worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

// الوضع الليلي (Dark Mode)
const themeBtn = document.getElementById("themeToggleBtn");
if (localStorage.getItem("theme") === "dark") {
  document.documentElement.setAttribute("data-theme", "dark");
  themeBtn.textContent = "☀️";
}
themeBtn.onclick = () => {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
  localStorage.setItem("theme", isDark ? "light" : "dark");
  themeBtn.textContent = isDark ? "🌙" : "☀️";
};

function showToast(msg) {
  const box = document.getElementById("toastBox");
  box.textContent = msg;
  box.classList.remove("hidden");
  setTimeout(() => box.classList.add("hidden"), 3500);
}

// التنقل بين التبويبات السفلية
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.target;
    document.querySelectorAll(".view-section").forEach((sec) => sec.classList.add("hidden"));
    document.getElementById(target).classList.remove("hidden");
  };
});

// بدء التطبيق بعد تسجيل الدخول
initAuthHandlers(async (userCtx) => {
  currentUserCtx = userCtx;
  const { profile, roleData } = userCtx;
  const prog = PROGRAMS_LIST.find((p) => p.id === profile.programId) || { name: "العلوم", requiredHours: 134 };

  document.getElementById("welcomeUserName").textContent = `أهلاً، ${profile.name}`;
  document.getElementById("userAcademicMeta").textContent = `${prog.name} • المستوى ${profile.level} • مجموعة ${profile.group}`;
  updateHomeProgress(profile);

  // التحقق من الصلاحيات
  const isStaff = roleData.status === "active" && ["leader", "doctor", "ta", "admin", "owner"].includes(roleData.role);
  const isAdmin = roleData.status === "active" && ["admin", "owner"].includes(roleData.role);

  const roleLabels = { student: "طالب", leader: "ليدر", doctor: "دكتور", ta: "معيد", admin: "مشرف", owner: "مالك المنصة" };
  document.getElementById("userRoleBadge").textContent = roleLabels[roleData.role] || "طالب";

  if (roleData.status === "pending") {
    document.getElementById("pendingBanner").classList.remove("hidden");
    document.getElementById("pendingRoleText").textContent = roleLabels[roleData.role] || "";
  } else {
    document.getElementById("pendingBanner").classList.add("hidden");
  }

  document.querySelectorAll(".staff-only").forEach((el) => el.classList.toggle("hidden", !isStaff));
  document.getElementById("adminNavBtn").classList.toggle("hidden", !isAdmin);

  // تحميل البيانات
  await Promise.all([
    loadAnnouncements(),
    loadCourses(),
    refreshSchedules()
  ]);

  initGpaCalculator(userCtx, showToast);
  if (isAdmin) await loadPendingRoles();
  setupModals();
}, showToast);

async function refreshSchedules() {
  cachedSchedules = await loadSchedules(currentUserCtx);
  document.getElementById("scheduleDayFilter").onchange = () => renderScheduleList(cachedSchedules, currentUserCtx.profile.group);
  document.getElementById("scheduleGroupFilter").oninput = () => renderScheduleList(cachedSchedules, currentUserCtx.profile.group);
}

// التبليغات
async function loadAnnouncements() {
  const list = document.getElementById("announcementsList");
  const q = query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(10));
  const snap = await getDocs(q);
  if (snap.empty) {
    list.innerHTML = `<p style="color:var(--text-muted); font-size:0.85rem;">لا توجد تبليغات جديدة حالياً.</p>`;
    return;
  }
  list.innerHTML = snap.docs.map((d) => {
    const a = d.data();
    return `
      <div style="padding:10px 0; border-bottom:1px solid var(--border);">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${a.title}</strong>
          <span class="badge ${a.priority === 'urgent' ? 'badge-danger' : 'badge-info'}">${a.priority === 'urgent' ? 'هام وعاجل' : 'تبليغ'}</span>
        </div>
        <p style="font-size:0.88rem; margin-top:4px;">${a.body}</p>
        <small style="color:var(--text-muted);">بواسطة: ${a.authorName || "الإدارة"}</small>
      </div>
    `;
  }).join("");
}

// المقررات والمحتوى
async function loadCourses() {
  const { profile } = currentUserCtx;
  const list = document.getElementById("coursesList");
  const q = query(
    collection(db, "courses"),
    where("programId", "in", [profile.programId, "all"]),
    where("level", "==", Number(profile.level))
  );
  const snap = await getDocs(q);
  if (snap.empty) {
    list.innerHTML = `<p style="color:var(--text-muted);">لا توجد مقررات مضافة لهذا المستوى بعد.</p>`;
    return;
  }
  list.innerHTML = snap.docs.map((d) => {
    const c = d.data();
    return `
      <div class="stat-box" style="text-align:right; cursor:pointer;" onclick="window.openCourse('${d.id}', '${c.code} - ${c.name}')">
        <span class="badge badge-info">${c.code} • ${c.credits} ساعات</span>
        <h4 style="margin:6px 0;">${c.name}</h4>
        <small style="color:var(--text-muted);">اضغط لعرض المحاضرات والملفات</small>
      </div>
    `;
  }).join("");
}

window.openCourse = async (courseId, title) => {
  selectedCourseId = courseId;
  document.getElementById("selectedCourseTitle").textContent = title;
  document.getElementById("courseDetailsCard").classList.remove("hidden");
  const matList = document.getElementById("materialsList");
  matList.innerHTML = "جاري التحميل...";

  const q = query(collection(db, "materials"), where("courseId", "==", courseId));
  const snap = await getDocs(q);
  if (snap.empty) {
    matList.innerHTML = `<p style="color:var(--text-muted);">لم يتم رفع محاضرات أو ملفات لهذا المقرر بعد.</p>`;
    return;
  }
  matList.innerHTML = snap.docs.map((d) => {
    const m = d.data();
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid var(--border); gap:8px;">
        <div>
          <span class="badge badge-warning">${m.category || "محاضرة"}</span>
          <strong style="margin-right:6px;">${m.title}</strong>
        </div>
        <a href="${m.url}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">فتح الرابط ↗</a>
      </div>
    `;
  }).join("");
};

document.getElementById("closeCourseDetailsBtn").onclick = () => {
  document.getElementById("courseDetailsCard").classList.add("hidden");
};

// لوحة الأدمن لتفعيل الليدرز والدكاترة
async function loadPendingRoles() {
  const container = document.getElementById("pendingRolesList");
  const q = query(collection(db, "userRoles"), where("status", "==", "pending"));
  const snap = await getDocs(q);
  if (snap.empty) {
    container.innerHTML = `<p style="color:var(--text-muted);">لا توجد طلبات معلقة حالياً.</p>`;
    return;
  }
  container.innerHTML = snap.docs.map((d) => {
    const r = d.data();
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid var(--border); flex-wrap:wrap; gap:8px;">
        <div>
          <strong>${r.name}</strong> (${r.email})<br/>
          <small style="color:var(--primary);">يطلب صلاحية: ${r.role}</small>
        </div>
        <div style="display:flex; gap:6px;">
          <button class="btn btn-success btn-sm" onclick="window.approveRole('${d.id}', 'active')">تفعيل ✓</button>
          <button class="btn btn-danger btn-sm" onclick="window.approveRole('${d.id}', 'rejected')">رفض ✕</button>
        </div>
      </div>
    `;
  }).join("");
}

window.approveRole = async (uid, newStatus) => {
  await updateDoc(doc(db, "userRoles", uid), { status: newStatus, updatedAt: serverTimestamp() });
  showToast(newStatus === "active" ? "تم تفعيل الصلاحية بنجاح!" : "تم رفض الطلب");
  await loadPendingRoles();
};

// تفعيل إشعارات OneSignal
document.getElementById("enableNotifBtn").onclick = () => {
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  OneSignalDeferred.push(async function (OneSignal) {
    await OneSignal.init({
      appId: APP_CONFIG.oneSignalAppId,
      allowLocalhostAsSecureOrigin: true
    });
    await OneSignal.Notifications.requestPermission();
    await OneSignal.User.addTags({
      programId: currentUserCtx.profile.programId,
      level: String(currentUserCtx.profile.level),
      group: currentUserCtx.profile.group
    });
    showToast("تم تفعيل إشعارات محاضراتك بنجاح!");
  });
};

// إدارة نوافذ الإضافة (Modals)
function setupModals() {
  const backdrop = document.getElementById("modalBackdrop");
  const titleEl = document.getElementById("modalTitle");
  const bodyEl = document.getElementById("modalBody");
  document.getElementById("closeModalBtn").onclick = () => backdrop.classList.add("hidden");

  // 1. إضافة تبليغ
  document.getElementById("openAddAnnBtn").onclick = () => {
    titleEl.textContent = "نشر تبليغ جديد";
    bodyEl.innerHTML = `
      <form id="mAnnForm">
        <div class="form-group"><label>العنوان</label><input id="mAnnTitle" required /></div>
        <div class="form-group"><label>الأهمية</label>
          <select id="mAnnPrio"><option value="normal">عادي</option><option value="urgent">هام وعاجل</option></select>
        </div>
        <div class="form-group"><label>نص التبليغ</label><textarea id="mAnnBody" rows="3" required></textarea></div>
        <button class="btn btn-primary" style="width:100%;">نشر</button>
      </form>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("mAnnForm").onsubmit = async (e) => {
      e.preventDefault();
      await addDoc(collection(db, "announcements"), {
        title: document.getElementById("mAnnTitle").value,
        priority: document.getElementById("mAnnPrio").value,
        body: document.getElementById("mAnnBody").value,
        authorName: currentUserCtx.profile.name,
        createdAt: serverTimestamp()
      });
      backdrop.classList.add("hidden");
      showToast("تم نشر التبليغ!");
      await loadAnnouncements();
    };
  };

  // 2. إضافة مقرر
  document.getElementById("openAddCourseBtn").onclick = () => {
    titleEl.textContent = "إضافة مقرر دراسي";
    bodyEl.innerHTML = `
      <form id="mCourseForm">
        <div class="form-group"><label>كود المقرر (مثال: 101 ر)</label><input id="mCCode" required /></div>
        <div class="form-group"><label>اسم المقرر</label><input id="mCName" required /></div>
        <div class="form-group"><label>عدد الساعات المعتمدة</label><input type="number" id="mCCredits" value="3" min="1" max="4" required /></div>
        <button class="btn btn-primary" style="width:100%;">حفظ المقرر</button>
      </form>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("mCourseForm").onsubmit = async (e) => {
      e.preventDefault();
      await addDoc(collection(db, "courses"), {
        code: document.getElementById("mCCode").value.trim(),
        name: document.getElementById("mCName").value.trim(),
        credits: Number(document.getElementById("mCCredits").value),
        programId: currentUserCtx.profile.programId,
        level: Number(currentUserCtx.profile.level),
        createdAt: serverTimestamp()
      });
      backdrop.classList.add("hidden");
      showToast("تمت إضافة المقرر!");
      await loadCourses();
    };
  };

  // 3. إضافة رابط محتوى لمقرر
  document.getElementById("openAddMaterialBtn").onclick = () => {
    titleEl.textContent = "إضافة محاضرة / ملف (رابط موثوق)";
    bodyEl.innerHTML = `
      <form id="mMatForm">
        <div class="form-group"><label>التصنيف</label>
          <select id="mMatCat"><option value="محاضرة">محاضرة</option><option value="سكشن">سكشن / عملي</option><option value="ملخص">ملخص / شيت</option><option value="امتحان سابق">امتحان سابق</option></select>
        </div>
        <div class="form-group"><label>عنوان الملف</label><input id="mMatTitle" required placeholder="مثال: المحاضرة الأولى PDF" /></div>
        <div class="form-group"><label>الرابط (Google Drive / YouTube / Telegram / OneDrive)</label><input type="url" id="mMatUrl" required placeholder="https://drive.google.com/..." /></div>
        <button class="btn btn-success" style="width:100%;">إضافة الرابط</button>
      </form>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("mMatForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await addDoc(collection(db, "materials"), {
          courseId: selectedCourseId,
          category: document.getElementById("mMatCat").value,
          title: document.getElementById("mMatTitle").value.trim(),
          url: document.getElementById("mMatUrl").value.trim(),
          createdAt: serverTimestamp()
        });
        backdrop.classList.add("hidden");
        showToast("تمت إضافة المحتوى بنجاح!");
        window.openCourse(selectedCourseId, document.getElementById("selectedCourseTitle").textContent);
      } catch (err) {
        showToast("تأكد أن الرابط من Google Drive أو YouTube أو Telegram أو OneDrive");
      }
    };
  };

  // 4. إضافة موعد في الجدول
  document.getElementById("openAddScheduleBtn").onclick = () => {
    titleEl.textContent = "إضافة موعد في الجدول";
    bodyEl.innerHTML = `
      <form id="mSchedForm">
        <div class="form-group"><label>اسم المقرر</label><input id="mSCourse" required /></div>
        <div class="grid-2">
          <div class="form-group"><label>النوع</label><select id="mSType"><option value="محاضرة">محاضرة</option><option value="سكشن">سكشن</option></select></div>
          <div class="form-group"><label>اليوم</label>
            <select id="mSDay"><option>السبت</option><option>الأحد</option><option>الإثنين</option><option>الثلاثاء</option><option>الأربعاء</option><option>الخميس</option></select>
          </div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label>من الساعة</label><input type="time" id="mSStart" value="09:00" required /></div>
          <div class="form-group"><label>إلى الساعة</label><input type="time" id="mSEnd" value="11:00" required /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label>المدرج / المعمل</label><input id="mSLoc" placeholder="مدرج 1" required /></div>
          <div class="form-group"><label>المجموعة (أو all للكل)</label><input id="mSGroup" value="all" required /></div>
        </div>
        <div class="form-group"><label>الدكتور / المعيد</label><input id="mSInst" /></div>
        <button class="btn btn-primary" style="width:100%;">إضافة للجدول</button>
      </form>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("mSchedForm").onsubmit = async (e) => {
      e.preventDefault();
      await addScheduleEntry({
        courseName: document.getElementById("mSCourse").value.trim(),
        type: document.getElementById("mSType").value,
        day: document.getElementById("mSDay").value,
        startTime: document.getElementById("mSStart").value,
        endTime: document.getElementById("mSEnd").value,
        location: document.getElementById("mSLoc").value.trim(),
        group: document.getElementById("mSGroup").value.trim() || "all",
        instructor: document.getElementById("mSInst").value.trim(),
        programId: currentUserCtx.profile.programId,
        level: Number(currentUserCtx.profile.level)
      });
      backdrop.classList.add("hidden");
      showToast("تمت إضافة الموعد للجدول!");
      await refreshSchedules();
    };
  };
}