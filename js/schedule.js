// js/schedule.js
import { db, esc } from "./firebase-config.js";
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

export function renderScheduleList(items, userGroup = "", canDelete = false) {
  const listEl = document.getElementById("scheduleList");
  const dayFilter = document.getElementById("scheduleDayFilter").value;
  const groupFilter = (document.getElementById("scheduleGroupFilter").value || userGroup || "").trim().toLowerCase();

  const filtered = items.filter((item) => {
    const matchDay = dayFilter === "all" || item.day === dayFilter;
    const itemGroup = (item.group || "all").toLowerCase();
    const matchGroup = !groupFilter || groupFilter === "all" || itemGroup === "all" || itemGroup.split(/[,،]/).map((g) => g.trim()).includes(groupFilter);
    return matchDay && matchGroup;
  });

  if (!filtered.length) {
    listEl.innerHTML = `<p style="color:var(--text-muted); text-align:center; padding:16px;">لا توجد مواعيد مسجلة مطابقة للتصفية الحالية.</p>`;
    return;
  }

  listEl.innerHTML = filtered.map((item) => `
    <div class="card" style="padding:12px; margin-bottom:10px; border-right:4px solid ${item.type === 'سكشن' ? 'var(--warning)' : 'var(--primary)'};">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <strong>${esc(item.courseName)} <span class="badge badge-info">${esc(item.type || "محاضرة")}</span></strong>
        <span class="badge badge-success">${esc(item.day)} | ${esc(item.startTime)} -${esc(item.endTime)}</span>
      </div>
      <div style="font-size:0.85rem; color:var(--text-muted); margin-top:6px;">
        📍 المكان: <strong>${esc(item.location || "غير محدد")}</strong> &nbsp;|&nbsp;
        👥 المجموعة: <strong>${esc(item.group || "الكل")}</strong> &nbsp;|&nbsp;
        👨‍🏫 ${esc(item.instructor || "")}
        ${canDelete ? `<button class="btn btn-danger btn-sm" data-del="schedules/${item.id}">حذف</button>` : ""}
      </div>
    </div>
  `).join("");
}

function renderNextLecture(items, userGroup) {
  const box = document.getElementById("nextLectureContent");
  const jsDayToArabic = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const minutesAway = (i) => {
    const [h, m] = (i.startTime || "00:00").split(":").map(Number);
    let diff = ((jsDayToArabic.indexOf(i.day) - now.getDay() + 7) % 7) * 1440 + h * 60 + m - nowMin;
    return diff < 0 ? diff + 7 * 1440 : diff;
  };
  const mine = (userGroup || "").toLowerCase();
  const next = items
    .filter((i) => !i.group || i.group === "all" || i.group.toLowerCase().split(/[,،]/).map((g) => g.trim()).includes(mine))
    .sort((a, b) => minutesAway(a) - minutesAway(b))[0];
  box.innerHTML = next
    ? `<div style="color:var(--text);"><strong>${esc(next.courseName)}</strong> (${esc(next.type || "محاضرة")})<br/>
       <span style="font-size:0.85rem; color:var(--primary);">${esc(next.day)} الساعة ${esc(next.startTime)} — ${esc(next.location || "الكلية")}</span></div>`
    : "لم يتم إضافة جدول لمستواك بعد.";
}

export async function addScheduleEntry(data) {
  await addDoc(collection(db, "schedules"), {
    ...data,
    createdAt: serverTimestamp()
  });
}