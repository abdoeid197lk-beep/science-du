// js/schedule.js
import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const DAYS_ORDER = ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس"];

export async function loadSchedules(userCtx) {
  const { profile } = userCtx;
  const q = query(
    collection(db, "schedules"),
    where("programId", "in", [profile.programId, "all"]),
    where("level", "==", Number(profile.level))
  );

  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // ترتيب حسب اليوم ثم وقت البداية
  items.sort((a, b) => {
    const dayDiff = DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day);
    if (dayDiff !== 0) return dayDiff;
    return (a.startTime || "").localeCompare(b.startTime || "");
  });

  renderScheduleList(items, profile.group);
  renderNextLecture(items, profile.group);
  return items;
}

export function renderScheduleList(items, userGroup = "") {
  const listEl = document.getElementById("scheduleList");
  const dayFilter = document.getElementById("scheduleDayFilter").value;
  const groupFilter = (document.getElementById("scheduleGroupFilter").value || userGroup || "").trim().toLowerCase();

  const filtered = items.filter((item) => {
    const matchDay = dayFilter === "all" || item.day === dayFilter;
    const itemGroup = (item.group || "all").toLowerCase();
    const matchGroup = !groupFilter || itemGroup === "all" || itemGroup.includes(groupFilter);
    return matchDay && matchGroup;
  });

  if (!filtered.length) {
    listEl.innerHTML = `<p style="color:var(--text-muted); text-align:center; padding:16px;">لا توجد مواعيد مسجلة مطابقة للتصفية الحالية.</p>`;
    return;
  }

  listEl.innerHTML = filtered.map((item) => `
    <div class="card" style="padding:12px; margin-bottom:10px; border-right:4px solid ${item.type === 'سكشن' ? 'var(--warning)' : 'var(--primary)'};">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <strong>${item.courseName} <span class="badge badge-info">${item.type || "محاضرة"}</span></strong>
        <span class="badge badge-success">${item.day} | ${item.startTime} -${item.endTime}</span>
      </div>
      <div style="font-size:0.85rem; color:var(--text-muted); margin-top:6px;">
        📍 المكان: <strong>${item.location || "غير محدد"}</strong> &nbsp;|&nbsp;
        👥 المجموعة: <strong>${item.group || "الكل"}</strong> &nbsp;|&nbsp;
        👨‍🏫 ${item.instructor || ""}
      </div>
    </div>
  `).join("");
}

function renderNextLecture(items, userGroup) {
  const box = document.getElementById("nextLectureContent");
  const jsDayToArabic = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const now = new Date();
  const todayName = jsDayToArabic[now.getDay()];
  const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  const myItems = items.filter((i) => !i.group || i.group === "all" || i.group.toLowerCase() === (userGroup || "").toLowerCase());
  const upcomingToday = myItems.find((i) => i.day === todayName && (i.startTime || "") >= currentHHMM);

  if (upcomingToday) {
    box.innerHTML = `
      <div style="color:var(--text);">
        <strong>${upcomingToday.courseName}</strong> (${upcomingToday.type || "محاضرة"})<br/>
        <span style="font-size:0.85rem; color:var(--primary);">اليوم (${upcomingToday.day}) الساعة ${upcomingToday.startTime} —${upcomingToday.location || "الكلية"}</span>
      </div>
    `;
  } else if (myItems.length) {
    const first = myItems[0];
    box.innerHTML = `
      <div style="color:var(--text);">
        لا توجد محاضرات متبقية اليوم. أقرب موعد: <strong>${first.courseName}</strong> يوم <strong>${first.day}</strong> الساعة <strong>${first.startTime}</strong> (${first.location || ""}).
      </div>
    `;
  } else {
    box.innerHTML = `لم يتم إضافة جدول لمستواك بعد. سيظهر هنا تلقائياً فور نشره من الليدر.`;
  }
}

export async function addScheduleEntry(data) {
  await addDoc(collection(db, "schedules"), {
    ...data,
    createdAt: serverTimestamp()
  });
}