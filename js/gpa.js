import { db, ACADEMIC_RULES, PROGRAMS_LIST, esc } from "./firebase-config.js";
import { doc, updateDoc, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let gradeRows = [];

export async function initGpaCalculator(userCtx, showToast) {
  const { uid, profile } = userCtx;

  if (Array.isArray(profile.savedGrades) && profile.savedGrades.length) {
    gradeRows = profile.savedGrades.map((r) => ({ ...r }));
  } else {
    gradeRows = await fetchDepartmentCoursesAsEmptyRows(profile);
  }

  renderGpaRows();
  recalculateGpa();

  document.getElementById("loadDeptCoursesGpaBtn").onclick = async () => {
    const fresh = await fetchDepartmentCoursesAsEmptyRows(profile);
    if (!fresh.length) {
      showToast("لا توجد مقررات مسجلة لشعبتك ومستواك في قاعدة البيانات بعد");
      return;
    }
    const have = new Set(gradeRows.map((r) => (r.code || r.name).trim().toUpperCase()));
    gradeRows = gradeRows.filter((r) => r.code || r.name || r.grade)
      .concat(fresh.filter((r) => !have.has((r.code || r.name).trim().toUpperCase())));
    renderGpaRows();
    recalculateGpa();
    showToast("تمت إضافة المقررات الجديدة بدون مسح درجاتك السابقة");
  };

  document.getElementById("addGpaRowBtn").onclick = () => {
    gradeRows.push({ code: "", name: "", credits: 3, grade: "", passedFinal30: true });
    renderGpaRows();
    recalculateGpa();
  };

  document.getElementById("saveGpaBtn").onclick = async () => {
    const stats = recalculateGpa();
    try {
      await updateDoc(doc(db, "users", uid), {
        savedGrades: gradeRows,
        gpa: stats.cgpa,
        earnedHours: stats.earnedHours
      });
      profile.savedGrades = gradeRows.map((r) => ({ ...r }));
      profile.gpa = stats.cgpa;
      profile.earnedHours = stats.earnedHours;
      updateHomeProgress(profile);
      showToast("تم حفظ سجلك الأكاديمي والمعدل التراكمي بنجاح!");
    } catch (err) {
      showToast("حدث خطأ أثناء حفظ البيانات");
    }
  };
}

async function fetchDepartmentCoursesAsEmptyRows(profile) {
  try {
    const q = query(
      collection(db, "courses"),
      where("programId", "in", [profile.programId, "all"]),
      where("level", "==", Number(profile.level))
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return [{ code: "", name: "", credits: 3, grade: "", passedFinal30: true }];
    }
    return snap.docs.map((d) => {
      const c = d.data();
      return {
        code: c.code || "",
        name: c.name || "",
        credits: Number(c.credits) || 3,
        grade: "", // مصفرة لحين اختيار الطالب لتقديره
        passedFinal30: true
      };
    });
  } catch (err) {
    return [{ code: "", name: "", credits: 3, grade: "", passedFinal30: true }];
  }
}

function renderGpaRows() {
  const container = document.getElementById("gpaRowsContainer");
  const baseOptions = `<option value="">-- اختر التقدير --</option>` +
    ACADEMIC_RULES.grades.map(
      (g) => `<option value="${g.symbol}">${g.symbol} (${g.points.toFixed(2)}) - ${g.label}</option>`
    ).join("") +
    `<option value="P">P (ناجح بدون نقاط)</option>`;

  container.innerHTML = gradeRows.map((row, idx) => `
    <div class="card" style="padding:10px; margin-bottom:8px; background:var(--bg);">
      <div class="grid-2" style="gap:8px;">
        <input type="text" placeholder="كود المقرر" value="${esc(row.code)}" data-idx="${idx}" data-field="code" class="gpa-input" />
        <input type="text" placeholder="اسم المقرر" value="${esc(row.name)}" data-idx="${idx}" data-field="name" class="gpa-input" />
      </div>
      <div style="display:flex; gap:8px; margin-top:8px; align-items:center; flex-wrap:wrap;">
        <select data-idx="${idx}" data-field="credits" class="gpa-input" style="width:95px;">
          <option value="1" ${Number(row.credits) === 1 ? "selected" : ""}>1 ساعة</option>
          <option value="2" ${Number(row.credits) === 2 ? "selected" : ""}>2 ساعة</option>
          <option value="3" ${Number(row.credits) === 3 ? "selected" : ""}>3 ساعات</option>
          <option value="4" ${Number(row.credits) === 4 ? "selected" : ""}>4 ساعات</option>
        </select>
        <select data-idx="${idx}" data-field="grade" class="gpa-input" style="width:165px;">
          ${baseOptions.replace(`value="${row.grade || ""}"`, `value="${row.grade || ""}" selected`)}
        </select>
        <label style="font-size:0.78rem; display:flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="checkbox" data-idx="${idx}" data-field="passedFinal30" class="gpa-check" ${row.passedFinal30 !== false ? "checked" : ""} style="width:auto;" />
          اجتاز 30% تحريري
        </label>
        <button class="btn btn-danger btn-sm remove-gpa-row" data-idx="${idx}" style="margin-right:auto;">حذف</button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll(".gpa-input").forEach((el) => {
    el.onchange = (e) => {
      const i = Number(e.target.dataset.idx);
      const f = e.target.dataset.field;
      gradeRows[i][f] = f === "credits" ? Number(e.target.value) : e.target.value;
      recalculateGpa();
    };
  });

  container.querySelectorAll(".gpa-check").forEach((el) => {
    el.onchange = (e) => {
      const i = Number(e.target.dataset.idx);
      gradeRows[i].passedFinal30 = e.target.checked;
      recalculateGpa();
    };
  });

  container.querySelectorAll(".remove-gpa-row").forEach((btn) => {
    btn.onclick = (e) => {
      const i = Number(e.target.dataset.idx);
      gradeRows.splice(i, 1);
      renderGpaRows();
      recalculateGpa();
    };
  });
}

export function recalculateGpa() {
  const latestCoursesMap = new Map();
  gradeRows.forEach((row, index) => {
    if (!row.grade) return; // تجاهل المواد اللي لسه ما اتخترش ليها تقدير
    const key = (row.code || row.name || `row_${index}`).trim().toUpperCase();
    latestCoursesMap.set(key, row);
  });

  let totalPoints = 0;
  let gpaHours = 0;
  let earnedHours = 0;
  let hasAnyFailure = false;

  latestCoursesMap.forEach((row) => {
    const credits = Number(row.credits) || 0;
    const isHumanRights = ACADEMIC_RULES.passFailCourses.includes((row.code || "").trim()) || row.grade === "P";
    const effectiveGrade = row.passedFinal30 === false ? "F" : row.grade;

    if (isHumanRights) {
      if (effectiveGrade !== "F") earnedHours += credits;
      return;
    }

    const gradeObj = ACADEMIC_RULES.grades.find((g) => g.symbol === effectiveGrade) || { points: 0 };
    gpaHours += credits;
    totalPoints += gradeObj.points * credits;

    if (effectiveGrade !== "F") {
      earnedHours += credits;
    } else {
      hasAnyFailure = true;
    }
  });

  const cgpa = gpaHours > 0 ? Number((totalPoints / gpaHours).toFixed(3)) : 0;
  document.getElementById("gpaResultVal").textContent = cgpa.toFixed(2);
  document.getElementById("earnedHoursVal").textContent = `${earnedHours} ساعة`;

  const limits = ACADEMIC_RULES.registrationLimits;
  let advice = `الحد المسموح للتسجيل: ${limits.normalMinHours} إلى ${limits.normalMaxHours} ساعة`;
  if (gpaHours > 0 && cgpa < limits.probationGpa) {
    advice = `⚠️ إنذار أكاديمي (< 2.00): الحد الأقصى للتسجيل ${limits.probationMaxHours} ساعة`;
  } else if (cgpa >= limits.honorGpa) {
    advice = `🌟 متفوق (≥ 3.00): يحق لك التسجيل حتى ${limits.honorMaxHours} ساعة`;
  }
  document.getElementById("regLimitAdvice").textContent = advice;

  const honorEl = document.getElementById("gpaHonorBadge");
  if (gpaHours > 0 && cgpa >= ACADEMIC_RULES.honorsRequirements.minCgpa && !gradeRows.some((r) => r.grade && (r.grade === "F" || r.passedFinal30 === false))) {
    honorEl.innerHTML = `<span class="badge badge-success">🏅 مؤهل مبدئياً لمرتبة الشرف</span>`;
  } else {
    honorEl.innerHTML = "";
  }

  return { cgpa, earnedHours };
}

export function updateHomeProgress(profile) {
  const prog = PROGRAMS_LIST.find((p) => p.id === profile.programId) || { name: "عام", requiredHours: 134 };
  const earned = Number(profile.earnedHours) || 0;
  const pct = Math.min(100, Math.round((earned / prog.requiredHours) * 100));
  document.getElementById("gradHoursLabel").textContent = `${earned} / ${prog.requiredHours} ساعة (${pct}%)`;
  document.getElementById("gradProgressBar").style.width = `${pct}%`;
}
