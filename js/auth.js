import { auth, db, googleProvider, PROGRAMS_LIST, esc } from "./firebase-config.js";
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
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let registering = false;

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

  registerForm.onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const pass = document.getElementById("regPassword").value;
    const role = document.getElementById("regRole").value;
    const programId = document.getElementById("regProgram").value;
    const level = Number(document.getElementById("regLevel").value);
    const group = document.getElementById("regGroup").value.trim() || "G1";

    registering = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await createInitialUserDocs(cred.user.uid, { name, email, role, programId, level, group });
      await loadUserProfileAndStart(cred.user, onUserReady);
      showToast("تم إنشاء الحساب بنجاح!");
    } catch (err) {
      showToast("تعذر إنشاء الحساب: " + err.message);
      if (auth.currentUser) location.reload();
    } finally {
      registering = false;
    }
  };

  document.getElementById("googleLoginBtn").onclick = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      showToast("تعذر الدخول بحساب Google");
    }
  };

  // إجبار استكمال البيانات الأكاديمية عند الدخول لأول مرة أو وجود بيانات ناقصة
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

  document.getElementById("logoutBtn").onclick = () => signOut(auth).then(() => location.reload());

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

    if (registering) return;

    const [userSnap, roleSnap] = await Promise.all([
      getDoc(doc(db, "users", user.uid)),
      getDoc(doc(db, "userRoles", user.uid))
    ]);

    const pData = userSnap.exists() ? userSnap.data() : null;
    const isIncomplete = !pData || !pData.programId || !pData.level || !pData.group || !roleSnap.exists();

    if (isIncomplete) {
      document.getElementById("appShell").classList.add("hidden");
      document.getElementById("cpName").value = (pData && pData.name) || user.displayName || "";
      document.getElementById("completeProfileSection").classList.remove("hidden");
      return;
    }

    await loadUserProfileAndStart(user, onUserReady);
  });
}

async function createInitialUserDocs(uid, data) {
  const userRef = doc(db, "users", uid);
  const roleRef = doc(db, "userRoles", uid);
  const [u, r] = await Promise.all([getDoc(userRef), getDoc(roleRef)]);
  const base = { name: data.name, email: data.email, programId: data.programId, level: data.level, group: data.group };
  const fresh = u.exists() ? {} : { earnedHours: 0, gpa: 0, savedGrades: [], createdAt: serverTimestamp() };
  await setDoc(userRef, { ...base, ...fresh }, { merge: true });
  if (!r.exists()) {
    await setDoc(roleRef, {
      role: data.role,
      status: data.role === "student" ? "active" : "pending",
      name: data.name,
      email: data.email,
      programId: data.programId,
      updatedAt: serverTimestamp()
    });
  }
}

export async function updateUserProfileData(uid, currentRoleData, updates) {
  await updateDoc(doc(db, "users", uid), {
    name: updates.name,
    programId: updates.programId,
    level: Number(updates.level),
    group: updates.group,
    updatedAt: serverTimestamp()
  });

  const protectedRole = ["admin", "owner"].includes(currentRoleData.role);
  const role = protectedRole ? currentRoleData.role : updates.role || currentRoleData.role;
  const needsApproval = !protectedRole && (role !== currentRoleData.role ||
    (role === "leader" && updates.programId !== currentRoleData.programId));
  const newStatus = needsApproval ? (role === "student" ? "active" : "pending") : currentRoleData.status;

  await updateDoc(doc(db, "userRoles", uid), {
    name: updates.name,
    programId: updates.programId,
    role,
    status: newStatus,
    updatedAt: serverTimestamp()
  });

  return { role, status: newStatus, programId: updates.programId };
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
