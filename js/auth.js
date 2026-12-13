// js/auth.js
import { auth, db, googleProvider, PROGRAMS_LIST } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export function populateProgramsDropdowns() {
  const selects = [document.getElementById("regProgram"), document.getElementById("cpProgram")];
  selects.forEach((sel) => {
    if (!sel) return;
    sel.innerHTML = PROGRAMS_LIST.map(
      (p) => `<option value="${p.id}">${p.name} (${p.requiredHours} ساعة)</option>`
    ).join("");
  });
}

export function initAuthHandlers(onUserReady, showToast) {
  populateProgramsDropdowns();

  const tabLoginBtn = document.getElementById("tabLoginBtn");
  const tabRegisterBtn = document.getElementById("tabRegisterBtn");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");

  tabLoginBtn.onclick = () => {
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    tabLoginBtn.className = "btn btn-primary";
    tabRegisterBtn.className = "btn btn-outline";
  };

  tabRegisterBtn.onclick = () => {
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    tabRegisterBtn.className = "btn btn-primary";
    tabLoginBtn.className = "btn btn-outline";
  };

  // تسجيل الدخول بالبريد
  loginForm.onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const pass = document.getElementById("loginPassword").value;
    try {
      await signInWithEmailAndPassword(auth, email, pass);
    } catch (err) {
      showToast("خطأ في البريد الإلكتروني أو كلمة المرور");
    }
  };

  // إنشاء حساب جديد
  registerForm.onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const pass = document.getElementById("regPassword").value;
    const role = document.getElementById("regRole").value;
    const programId = document.getElementById("regProgram").value;
    const level = Number(document.getElementById("regLevel").value);
    const group = document.getElementById("regGroup").value.trim() || "G1";

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await createInitialUserDocs(cred.user.uid, { name, email, role, programId, level, group });
      showToast("تم إنشاء الحساب بنجاح!");
    } catch (err) {
      showToast("تعذر إنشاء الحساب: " + err.message);
    }
  };

  // تسجيل الدخول بجوجل
  document.getElementById("googleLoginBtn").onclick = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      showToast("تعذر الدخول بحساب Google");
    }
  };

  // إكمال بيانات Google لأول مرة
  document.getElementById("completeProfileForm").onsubmit = async (e) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    const name = document.getElementById("cpName").value.trim();
    const role = document.getElementById("cpRole").value;
    const programId = document.getElementById("cpProgram").value;
    const level = Number(document.getElementById("cpLevel").value);
    const group = document.getElementById("cpGroup").value.trim() || "G1";

    await createInitialUserDocs(user.uid, {
      name,
      email: user.email,
      role,
      programId,
      level,
      group
    });
    document.getElementById("completeProfileSection").classList.add("hidden");
    await loadUserProfileAndStart(user, onUserReady);
  };

  // تسجيل الخروج
  document.getElementById("logoutBtn").onclick = () => signOut(auth);

  // مراقبة حالة الدخول
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      document.getElementById("authSection").classList.remove("hidden");
      document.getElementById("appShell").classList.add("hidden");
      document.getElementById("completeProfileSection").classList.add("hidden");
      document.getElementById("logoutBtn").classList.add("hidden");
      return;
    }

    document.getElementById("authSection").classList.add("hidden");
    document.getElementById("logoutBtn").classList.remove("hidden");

    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) {
      document.getElementById("cpName").value = user.displayName || "";
      document.getElementById("completeProfileSection").classList.remove("hidden");
      return;
    }

    await loadUserProfileAndStart(user, onUserReady);
  });
}

async function createInitialUserDocs(uid, data) {
  const status = data.role === "student" ? "active" : "pending";
  await setDoc(doc(db, "users", uid), {
    name: data.name,
    email: data.email,
    programId: data.programId,
    level: data.level,
    group: data.group,
    earnedHours: 0,
    gpa: 0,
    savedGrades: [],
    createdAt: serverTimestamp()
  });

  await setDoc(doc(db, "userRoles", uid), {
    role: data.role,
    status: status,
    name: data.name,
    email: data.email,
    programId: data.programId,
    updatedAt: serverTimestamp()
  });
}

async function loadUserProfileAndStart(user, onUserReady) {
  const [userSnap, roleSnap] = await Promise.all([
    getDoc(doc(db, "users", user.uid)),
    getDoc(doc(db, "userRoles", user.uid))
  ]);

  const profile = userSnap.data();
  const roleData = roleSnap.exists() ? roleSnap.data() : { role: "student", status: "active" };

  document.getElementById("appShell").classList.remove("hidden");
  onUserReady({ uid: user.uid, profile, roleData });
}