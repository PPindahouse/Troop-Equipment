// ══════════════════════════════════════════════════════════════════════
// CHUCKBOX DATA LAYER
// Patrols, categories, and items now live in Firestore (per-troop) instead
// of a hardcoded array, so the admin panel can edit them. This module
// provides live-loading helpers plus the same status/cycle logic as before.
// ══════════════════════════════════════════════════════════════════════

import {
  collection, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, TROOP_ID } from "./core.js";

// ── LIVE COLLECTIONS ──────────────────────────────────────────────────────
export function watchPatrols(callback) {
  const q = query(collection(db, "troops", TROOP_ID, "patrols"), orderBy("order", "asc"));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

export function watchCategories(callback) {
  const q = query(collection(db, "troops", TROOP_ID, "categories"), orderBy("order", "asc"));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

export function watchChuckboxItems(callback) {
  const q = query(collection(db, "troops", TROOP_ID, "chuckboxItems"), orderBy("order", "asc"));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

// ── STATUS DEFINITIONS ───────────────────────────────────────────────────
// Order matters — this is the cycle order admins click through.
// Items start at "neutral" during check-in and must be moved off it before
// the chuckbox can be submitted. Neutral is never persisted (see chuckbox.js).

export const STATUS_CYCLE_REGULAR    = ["neutral", "checked", "damaged", "missing"];
export const STATUS_CYCLE_CONSUMABLE = ["neutral", "checked", "low", "empty"];

export const STATUS_META = {
  checked: { label: "Checked", color: "checked",
    describe: (item) => `${item.name} is correctly present in the box.` },
  low: { label: "Low", color: "low",
    describe: (item) => `${item.name} is present but running low — consider restocking soon.` },
  empty: { label: "Empty", color: "empty",
    describe: (item) => `${item.name} is out and needs to be restocked before the next outing.` },
  damaged: { label: "Damaged", color: "damaged",
    describe: (item) => `${item.name} is in the box but damaged — check before relying on it.` },
  missing: { label: "Missing", color: "missing",
    describe: (item) => item.quantity && item.quantity > 1
      ? `At least one ${item.name} is missing from the box.`
      : `${item.name} is missing from the box.` },
  neutral: { label: "Needs Check", color: "neutral",
    describe: (item) => `${item.name} needs to be checked and assigned a status.` }
};

export function missingLabel(item, missingCount) {
  if (item.quantity && item.quantity > 1) return `Missing x${missingCount || 1}`;
  return "Missing";
}

// Returns true if `item` belongs to `patrolId` — patrol-exclusive items
// (exclusivePatrolIds.length > 0) only show for those patrols; everything
// else (categorized items) shows for all patrols.
export function itemBelongsTo(item, patrolId) {
  if (!item.exclusivePatrolIds || item.exclusivePatrolIds.length === 0) return true;
  return item.exclusivePatrolIds.includes(patrolId);
}

export function isPatrolExclusive(item) {
  return !!(item.exclusivePatrolIds && item.exclusivePatrolIds.length > 0);
}

export function getCycleFor(item) {
  return item.isConsumable ? STATUS_CYCLE_CONSUMABLE : STATUS_CYCLE_REGULAR;
}
