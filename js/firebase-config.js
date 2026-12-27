// js/firebase-config.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const APP_CONFIG = {
  appName: "منصة علوم دمياط",
  appShortName: "Science DU",
  oneSignalAppId: "335cd8b5-7ebc-4946-9a30-2c5d737d7d77",
  storageWorkerUrl: "https://science-du-files.abdo-eid197lk.workers.dev"
};

const firebaseConfig = {
  apiKey: "AIzaSyCg56iTTewRYEQU6NfCtRq5TNFauffMfC8",
  authDomain: "science-du.firebaseapp.com",
  projectId: "science-du",
  storageBucket: "science-du.firebasestorage.app",
  messagingSenderId: "585174394957",
  appId: "1:585174394957:web:0ec374874d82e5901f5404",
  measurementId: "G-62DEV6NNZF"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);

// قواعد لائحة الساعات المعتمدة - كلية العلوم جامعة دمياط
export const ACADEMIC_RULES = {
  levelThresholds: {
    1: 0,
    2: 28,
    3: 62,
    4: 96
  },
  grades: [
    { symbol: "A",  points: 4.00, minPercent: 90, label: "ممتاز" },
    { symbol: "A-", points: 3.67, minPercent: 85, label: "ممتاز منخفض" },
    { symbol: "B+", points: 3.33, minPercent: 80, label: "جيد جداً مرتفع" },
    { symbol: "B",  points: 3.00, minPercent: 75, label: "جيد جداً" },
    { symbol: "C+", points: 2.67, minPercent: 70, label: "جيد مرتفع" },
    { symbol: "C",  points: 2.33, minPercent: 65, label: "جيد" },
    { symbol: "D",  points: 2.00, minPercent: 60, label: "مقبول" },
    { symbol: "F",  points: 0.00, minPercent: 0,  label: "راسب" }
  ],
  passFailCourses: ["102 ع"], // حقوق الإنسان: تحسب ساعاتها ولا تدخل في الـ GPA
  minFinalExamRatio: 0.30,      // يشترط 30% في ورقة التحريري للنجاح
  registrationLimits: {
    probationGpa: 2.00,
    probationMaxHours: 12,
    normalMinHours: 12,
    normalMaxHours: 19,
    honorGpa: 3.00,
    honorMaxHours: 21
  },
  honorsRequirements: {
    minCgpa: 3.33,
    minLevelGpa: 3.00,
    noFailures: true
  }
};

// البرامج الـ 21 المعتمدة بالكلية
export const PROGRAMS_LIST = [
  // التخصصات المنفردة (134 ساعة)
  { id: "math", name: "الرياضيات (منفرد)", type: "single", requiredHours: 134, department: "الرياضيات" },
  { id: "cs", name: "علوم الحاسب (منفرد)", type: "single", requiredHours: 134, department: "الرياضيات" },
  { id: "physics", name: "الفيزياء (منفرد)", type: "single", requiredHours: 134, department: "الفيزياء" },
  { id: "chemistry", name: "الكيمياء (منفرد)", type: "single", requiredHours: 134, department: "الكيمياء" },
  { id: "botany", name: "علم النبات (منفرد)", type: "single", requiredHours: 134, department: "النبات والميكروبيولوجي" },
  { id: "zoology", name: "علم الحيوان (منفرد)", type: "single", requiredHours: 134, department: "علم الحيوان" },
  { id: "marine_bio", name: "علوم البحار البيولوجية (منفرد)", type: "single", requiredHours: 134, department: "علم الحيوان" },
  { id: "geology", name: "الجيولوجيا (منفرد)", type: "single", requiredHours: 134, department: "الجيولوجيا" },
  { id: "env_science", name: "العلوم البيئية (منفرد)", type: "single", requiredHours: 134, department: "العلوم البيئية" },
  { id: "env_bio", name: "العلوم البيئية البيولوجية (منفرد)", type: "single", requiredHours: 134, department: "العلوم البيئية" },

  // التخصصات المزدوجة (140 ساعة)
  { id: "phys_cs", name: "الفيزياء / علوم الحاسب", type: "double", requiredHours: 140, department: "الفيزياء والرياضيات" },
  { id: "biochem_chem", name: "الكيمياء الحيوية / الكيمياء", type: "double", requiredHours: 140, department: "الكيمياء" },
  { id: "botany_chem", name: "النبات / الكيمياء", type: "double", requiredHours: 140, department: "النبات والكيمياء" },
  { id: "micro_chem", name: "الميكروبيولوجي / الكيمياء", type: "double", requiredHours: 140, department: "النبات والكيمياء" },
  { id: "zoology_chem", name: "الحيوان / الكيمياء", type: "double", requiredHours: 140, department: "الحيوان والكيمياء" },
  { id: "ento_chem", name: "الحشرات / الكيمياء", type: "double", requiredHours: 140, department: "الحيوان والكيمياء" },
  { id: "geol_chem", name: "الجيولوجيا / الكيمياء", type: "double", requiredHours: 140, department: "الجيولوجيا والكيمياء" },
  { id: "env_chem", name: "العلوم البيئية / الكيمياء", type: "double", requiredHours: 140, department: "العلوم البيئية والكيمياء" },

  // البرامج المميزة بمصروفات (140 ساعة)
  { id: "mol_bio", name: "البيولوجيا الجزيئية (برنامج مميز)", type: "special", requiredHours: 140, department: "برامج خاصة" },
  { id: "biotech", name: "التكنولوجيا الحيوية والهندسة الوراثية (برنامج مميز)", type: "special", requiredHours: 140, department: "برامج خاصة" },
  { id: "petrol_geol", name: "جيولوجيا البترول والتعدين (برنامج مميز)", type: "special", requiredHours: 140, department: "برامج خاصة" }
];
