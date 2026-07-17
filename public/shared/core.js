// ══════════════════════════════════════════════════════════════════════
// SHARED CORE — Firebase init + troop context
// Every page imports from here. Handles:
//   - Reading the troop ID from the URL path (/1094/...)
//   - Loading that troop's settings doc
//   - Applying the header color
//   - Exposing password-check helpers used by every write
// ══════════════════════════════════════════════════════════════════════

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, getDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ── FIREBASE CONFIG ──────────────────────────────────────────────────────
const firebaseConfig = {
  apiKey: "AIzaSyAEfDeKEZ3l0XWVNTfy4pZMcRuE8KvwNTY",
  authDomain: "troop-equipment.firebaseapp.com",
  projectId: "troop-equipment",
  storageBucket: "troop-equipment.firebasestorage.app",
  messagingSenderId: "175531346010",
  appId: "1:175531346010:web:b8ff0a82e05ae8cebc3063"
};

export const app = initializeApp(firebaseConfig);
export const db  = getFirestore(app);

// ── TROOP ID FROM URL ────────────────────────────────────────────────────
// Site is hosted at troopequipment.web.app/{troopId}/... for every page.
// Example: troopequipment.web.app/1094/chuckboxes/
export function getTroopId() {
  const parts = location.pathname.split("/").filter(Boolean);
  if (parts.length === 0) {
    throw new Error("No troop ID found in URL. Expected /{troopId}/...");
  }
  return parts[0];
}

export const TROOP_ID = getTroopId();
export const troopRef = doc(db, "troops", TROOP_ID);

// ── LOAD TROOP SETTINGS (live) ───────────────────────────────────────────
// Call this once per page; pass a callback that runs every time settings
// change (color, types, thresholds, etc. all update live across tabs).
let _troopData = null;
const _listeners = [];

export function onTroopData(callback) {
  _listeners.push(callback);
  if (_troopData) callback(_troopData); // fire immediately if already loaded
}

onSnapshot(troopRef, (snap) => {
  if (!snap.exists()) {
    document.body.innerHTML = `<div style="padding:60px;text-align:center;font-family:sans-serif;">
      <h1>Troop Not Found</h1>
      <p>No troop exists at this URL. Check the link and try again.</p>
    </div>`;
    return;
  }
  _troopData = snap.data();
  applyHeaderColor(_troopData.headerColor);
  _listeners.forEach(cb => cb(_troopData));
}, (err) => {
  console.error("Troop load error:", err);
});

function applyHeaderColor(color) {
  if (!color) return;
  document.documentElement.style.setProperty("--green-dark", color);
}

// ── PASSWORD VERIFICATION (client-side, against the loaded troop doc) ───
// NOTE: this is a Spark-plan-compatible pattern. The password is compared
// in the browser against the value already loaded from Firestore. This is
// NOT cryptographically secure (see firestore.rules for the full rationale)
// but matches the troop's stated risk tolerance for this data.

export function checkBasicPassword(input) {
  return _troopData && input === _troopData.basicPassword;
}
export function checkAdminPassword(input) {
  return _troopData && input === _troopData.adminPassword;
}
export function getTroopData() {
  return _troopData;
}

// ── SHARED HELPERS ───────────────────────────────────────────────────────
export function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function daysBetween(isoStr) {
  return Math.floor((Date.now() - new Date(isoStr).getTime()) / (1000 * 60 * 60 * 24));
}

export function formatDate(isoStr) {
  return new Date(isoStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateShort(isoStr) {
  return new Date(isoStr).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit" });
}
