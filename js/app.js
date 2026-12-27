import { db, auth, APP_CONFIG, PROGRAMS_LIST, esc } from "./firebase-config.js";
import { initAuthHandlers, updateUserProfileData } from "./auth.js";
import { loadSchedules, renderScheduleList, addScheduleEntry } from "./schedule.js";
import { initGpaCalculator, updateHomeProgress } from "./gpa.js";
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let currentUserCtx = null;
let cachedSchedules = [];
let selectedCourseId = null;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

// الوضع الليلي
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

let toastTimer;
const isAdminUser = () => currentUserCtx.roleData.status === "active" && ["admin", "owner"].includes(currentUserCtx.roleData.role);
const delBtn = (path) => isAdminUser() ? `<button class="btn btn-danger btn-sm" data-del="${path}">حذف</button>` : "";
window.addEventListener("unhandledrejection", () => showToast("تعذر تنفيذ العملية، راجع صلاحياتك أو الاتصال"));
document.addEventListener("click", async (e) => {
  const path = e.target.dataset?.del;
  if (!path) return;
  e.stopPropagation();
  if (!confirm("تأكيد الحذف؟")) return;
  await deleteDoc(doc(db, ...path.split("/")));
  location.reload();
}, true);

function showToast(msg) {
  clearTimeout(toastTimer);
  const box = document.getElementById("toastBox");
  box.textContent = msg;
  box.classList.remove("hidden");
  toastTimer = setTimeout(() => box.classList.add("hidden"), 3500);
}

// ضغط الصور تلقائياً قبل الرفع لتقليل الحجم والحفاظ على الجودة
async function compressFileBeforeUpload(file) {
  if (!file.type.startsWith("image/") || file.size < 400 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (blob && blob.size < file.size) {
          const newName = file.name.replace(/\.[^.]+$/, ".jpg");
          resolve(new File([blob], newName, { type: "image/jpeg" }));
        } else {
          resolve(file);
        }
      }, "image/jpeg", 0.78);
    };
    img.onerror = () => resolve(file);
    img.src = url;
  });
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.target;
    document.querySelectorAll(".view-section").forEach((sec) => sec.classList.add("hidden"));
    document.getElementById(target).classList.remove("hidden");
  };
});

function renderUserHeaderUI() {
  const { profile, roleData } = currentUserCtx;
  const prog = PROGRAMS_LIST.find((p) => p.id === profile.programId) || { name: "العلوم", requiredHours: 134 };

  document.getElementById("welcomeUserName").textContent = `أهلاً، ${profile.name}`;
  document.getElementById("userAcademicMeta").textContent = `${prog.name} • المستوى ${profile.level} • مجموعة ${profile.group}`;
  updateHomeProgress(profile);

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
  return { isAdmin };
}

initAuthHandlers(async (userCtx) => {
  currentUserCtx = userCtx;
  const { isAdmin } = renderUserHeaderUI();

  setupModals();
  await Promise.allSettled([
    loadAnnouncements(),
    loadCourses(),
    refreshSchedules()
  ]);

  await initGpaCalculator(userCtx, showToast);
  if (isAdmin) await loadPendingRoles();
}, showToast);

async function refreshSchedules() {
  cachedSchedules = await loadSchedules(currentUserCtx);
  renderScheduleList(cachedSchedules, currentUserCtx.profile.group, isAdminUser());
  document.getElementById("scheduleDayFilter").onchange = () => renderScheduleList(cachedSchedules, currentUserCtx.profile.group, isAdminUser());
  document.getElementById("scheduleGroupFilter").oninput = () => renderScheduleList(cachedSchedules, currentUserCtx.profile.group, isAdminUser());
}

async function loadAnnouncements() {
  const list = document.getElementById("announcementsList");
  const q = query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(40));
  const snap = await getDocs(q);
  const docs = snap.docs.filter((d) => [undefined, "all", currentUserCtx.profile.programId].includes(d.data().programId)).slice(0, 10);
  if (!docs.length) {
    list.innerHTML = `<p style="color:var(--text-muted); font-size:0.85rem;">لا توجد تبليغات جديدة حالياً.</p>`;
    return;
  }
  list.innerHTML = docs.map((d) => {
    const a = d.data();
    return `
      <div style="padding:10px 0; border-bottom:1px solid var(--border);">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${esc(a.title)}</strong>
          <span class="badge ${a.priority === 'urgent' ? 'badge-danger' : 'badge-info'}">${a.priority === 'urgent' ? 'هام وعاجل' : 'تبليغ'}</span>
        </div>
        <p style="font-size:0.88rem; margin-top:4px;">${esc(a.body)}</p>
        <small style="color:var(--text-muted);">بواسطة: ${esc(a.authorName || "الإدارة")}</small> ${delBtn(`announcements/${d.id}`)}
      </div>
    `;
  }).join("");
}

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
      <div class="stat-box" style="text-align:right; cursor:pointer;" data-course="${d.id}" data-title="${esc(`${c.code} - ${c.name}`)}">
        <span class="badge badge-info">${esc(c.code)} • ${esc(c.credits)} ساعات</span>
        <h4 style="margin:6px 0;">${esc(c.name)}</h4>
        ${delBtn(`courses/${d.id}`)}
        <small style="color:var(--text-muted);">اضغط لعرض المحاضرات والملفات</small>
      </div>
    `;
  }).join("");
  list.querySelectorAll("[data-course]").forEach((el) => (el.onclick = () => window.openCourse(el.dataset.course, el.dataset.title)));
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
    const downloadUrl = m.fileId
      ? `${APP_CONFIG.storageWorkerUrl}/download?fileId=${encodeURIComponent(m.fileId)}&name=${encodeURIComponent(m.fileName || m.title)}`
      : /^https:\/\//i.test(m.url || "") ? m.url : "#";

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid var(--border); gap:8px;">
        <div>
          <span class="badge badge-warning">${esc(m.category || "محاضرة")}</span>
          <strong style="margin-right:6px;">${esc(m.title)}</strong>
          ${m.fileSize ? `<small style="color:var(--text-muted); display:block;">الحجم: ${(m.fileSize / (1024 * 1024)).toFixed(2)} MB</small>` : ""}
        </div>
        <a href="${esc(downloadUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">📥 تحميل / عرض</a>
        ${delBtn(`materials/${d.id}`)}
      </div>
    `;
  }).join("");
};

document.getElementById("closeCourseDetailsBtn").onclick = () => {
  document.getElementById("courseDetailsCard").classList.add("hidden");
};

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
          <strong>${esc(r.name)}</strong> (${esc(r.email)})<br/>
          <small style="color:var(--primary);">يطلب صلاحية: ${esc(r.role)}</small>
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

let oneSignalReady;
document.getElementById("enableNotifBtn").onclick = () => {
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  OneSignalDeferred.push(async (OneSignal) => {
    const base = new URL("./", location.href).pathname;
    oneSignalReady ||= OneSignal.init({
      appId: APP_CONFIG.oneSignalAppId,
      serviceWorkerPath: `${base.slice(1)}push/OneSignalSDKWorker.js`,
      serviceWorkerParam: { scope: `${base}push/` }
    });
    await oneSignalReady;
    await OneSignal.Notifications.requestPermission();
    if (!OneSignal.Notifications.permission) return showToast("لم يتم السماح بالإشعارات");
    const { programId, level, group } = currentUserCtx.profile;
    await OneSignal.User.addTags({ programId, level: String(level), group });
    showToast("تم تفعيل الإشعارات");
  });
};

function setupModals() {
  const backdrop = document.getElementById("modalBackdrop");
  const titleEl = document.getElementById("modalTitle");
  const bodyEl = document.getElementById("modalBody");
  document.getElementById("closeModalBtn").onclick = () => backdrop.classList.add("hidden");

  // 0. تعديل بيانات البروفايل
  document.getElementById("openEditProfileBtn").onclick = () => {
    const { profile, roleData } = currentUserCtx;
    const progOptions = PROGRAMS_LIST.map(
      (p) => `<option value="${p.id}" ${p.id === profile.programId ? "selected" : ""}>${p.name}</option>`
    ).join("");

    titleEl.textContent = "تعديل البيانات الأكاديمية";
    bodyEl.innerHTML = `
      <form id="mEditProfileForm">
        <div class="form-group"><label>الاسم بالكامل</label><input id="epName" value="${esc(profile.name)}" required /></div>
        <div class="form-group"><label>الصفة الأكاديمية</label>
          <select id="epRole">
            <option value="student" ${roleData.role === "student" ? "selected" : ""}>طالب</option>
            <option value="leader" ${roleData.role === "leader" ? "selected" : ""}>ليدر دفعة / شعبة</option>
            <option value="ta" ${roleData.role === "ta" ? "selected" : ""}>معيد</option>
            <option value="doctor" ${roleData.role === "doctor" ? "selected" : ""}>عضو هيئة تدريس / دكتور</option>
          </select>
        </div>
        <div class="form-group"><label>البرنامج / الشعبة</label><select id="epProgram">${progOptions}</select></div>
        <div class="grid-2">
          <div class="form-group"><label>المستوى</label>
            <select id="epLevel">
              <option value="1" ${Number(profile.level) === 1 ? "selected" : ""}>المستوى الأول</option>
              <option value="2" ${Number(profile.level) === 2 ? "selected" : ""}>المستوى الثاني</option>
              <option value="3" ${Number(profile.level) === 3 ? "selected" : ""}>المستوى الثالث</option>
              <option value="4" ${Number(profile.level) === 4 ? "selected" : ""}>المستوى الرابع</option>
            </select>
          </div>
          <div class="form-group"><label>المجموعة / السكشن</label><input id="epGroup" value="${esc(profile.group || "G1")}" required /></div>
        </div>
        <button class="btn btn-primary" style="width:100%;">حفظ التعديلات</button>
      </form>
    `;
    if (["admin", "owner"].includes(roleData.role)) {
      const sel = document.getElementById("epRole");
      sel.innerHTML = `<option value="${roleData.role}">${roleData.role === "owner" ? "مالك المنصة" : "مشرف"}</option>`;
      sel.disabled = true;
    }
    backdrop.classList.remove("hidden");
    document.getElementById("mEditProfileForm").onsubmit = async (e) => {
      e.preventDefault();
      const updates = {
        name: document.getElementById("epName").value.trim(),
        role: document.getElementById("epRole").value,
        programId: document.getElementById("epProgram").value,
        level: Number(document.getElementById("epLevel").value),
        group: document.getElementById("epGroup").value.trim() || "G1"
      };
      const newRoleState = await updateUserProfileData(currentUserCtx.uid, currentUserCtx.roleData, updates);
      currentUserCtx.profile = { ...currentUserCtx.profile, ...updates };
      currentUserCtx.roleData = { ...currentUserCtx.roleData, ...newRoleState };

      renderUserHeaderUI();
      backdrop.classList.add("hidden");
      showToast("تم تحديث بياناتك الأكاديمية بنجاح!");
      await Promise.all([loadCourses(), refreshSchedules(), initGpaCalculator(currentUserCtx, showToast)]);
    };
  };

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
        programId: currentUserCtx.roleData.role === "leader" ? currentUserCtx.profile.programId : "all",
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

  // 3. رفع ملف مباشر من الجهاز (مع ضغط وتخزين على تليجرام)
  document.getElementById("openAddMaterialBtn").onclick = () => {
    titleEl.textContent = "رفع ملف / محاضرة من الجهاز";
    bodyEl.innerHTML = `
      <form id="mMatForm">
        <div class="form-group"><label>التصنيف</label>
          <select id="mMatCat">
            <option value="محاضرة">محاضرة</option>
            <option value="سكشن">سكشن / عملي</option>
            <option value="ملخص">ملخص / شيت</option>
            <option value="امتحان سابق">امتحان سابق</option>
          </select>
        </div>
        <div class="form-group"><label>عنوان المحاضرة أو الملف</label><input id="mMatTitle" required placeholder="مثال: المحاضرة الأولى - ميكانيكا" /></div>
        <div class="form-group">
          <label>اختر الملف من جهازك (PDF / صور / Word / PowerPoint)</label>
          <input type="file" id="mMatFile" required accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.zip" />
          <small style="color:var(--text-muted); display:block; margin-top:4px;">يتم ضغط الملف تلقائياً وتخزينه سحابياً (الحد الأقصى 20MB)</small>
        </div>
        <div id="uploadStatusBox" class="hidden" style="margin-bottom:10px; font-size:0.85rem; color:var(--primary); font-weight:bold;">
          ⏳ جاري ضغط ورفع الملف، يرجى الانتظار...
        </div>
        <button type="submit" id="mMatSubmitBtn" class="btn btn-success" style="width:100%;">📤 رفع وحفظ في المقرر</button>
      </form>
    `;
    backdrop.classList.remove("hidden");
    document.getElementById("mMatForm").onsubmit = async (e) => {
      e.preventDefault();
      const fileInput = document.getElementById("mMatFile");
      const rawFile = fileInput.files[0];
      if (!rawFile) return;

      const submitBtn = document.getElementById("mMatSubmitBtn");
      const statusBox = document.getElementById("uploadStatusBox");
      submitBtn.disabled = true;
      statusBox.classList.remove("hidden");

      try {
        const compressedFile = await compressFileBeforeUpload(rawFile);
        if (compressedFile.size > 20 * 1024 * 1024) {
          throw new Error("حجم الملف بعد الضغط يتجاوز 20 ميجابايت");
        }

        const title = document.getElementById("mMatTitle").value.trim();
        const category = document.getElementById("mMatCat").value;
        const courseTitle = document.getElementById("selectedCourseTitle").textContent;

        const formData = new FormData();
        formData.append("file", compressedFile, compressedFile.name);
        formData.append("caption", `📚 ${courseTitle}\n📌 ${category}: ${title}\n👤 بواسطة: ${currentUserCtx.profile.name}`);

        const token = await auth.currentUser.getIdToken();
        const uploadRes = await fetch(`${APP_CONFIG.storageWorkerUrl}/upload`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData
        });
        const uploadData = await uploadRes.json();

        if (!uploadData.ok) {
          throw new Error(uploadData.error || "فشل رفع الملف");
        }

        await addDoc(collection(db, "materials"), {
          courseId: selectedCourseId,
          category,
          title,
          fileId: uploadData.fileId,
          fileName: uploadData.fileName,
          fileSize: uploadData.fileSize,
          uploadedBy: currentUserCtx.profile.name,
          createdAt: serverTimestamp()
        });

        backdrop.classList.add("hidden");
        showToast("تم ضغط ورفع الملف بنجاح!");
        window.openCourse(selectedCourseId, courseTitle);
      } catch (err) {
        showToast("خطأ: " + err.message);
        submitBtn.disabled = false;
        statusBox.classList.add("hidden");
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
      if (document.getElementById("mSEnd").value <= document.getElementById("mSStart").value) {
        showToast("وقت النهاية لازم يكون بعد البداية");
        return;
      }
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
