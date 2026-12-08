import {
  collection, doc, onSnapshot, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  db, TROOP_ID, troopRef, onTroopData, checkBasicPassword,
  escHtml, daysBetween, formatDate
} from "./shared/core.js";

// ── NAV: build troop-relative links ──────────────────────────────────────
document.querySelectorAll(".site-tab").forEach(tab => {
  const page = tab.dataset.page;
  if (page === "equipment") tab.href = `/${TROOP_ID}/`;
  if (page === "chuckboxes") tab.href = `/${TROOP_ID}/chuckboxes/`;
  if (page === "admin") tab.href = `/${TROOP_ID}/admin/`;
});

// ── TROOP SETTINGS ────────────────────────────────────────────────────────
let lateDays = 8;
let missingDays = 14;
let equipTypes = [];

onTroopData((troop) => {
  document.getElementById("troopTitle").textContent = `Troop ${TROOP_ID}`;
  document.getElementById("troopSub").textContent = troop.location; 
  lateDays = troop.lateDays ?? 8;
  missingDays = lateDays + (troop.missingDaysOffset ?? 6);
  equipTypes = troop.equipmentTypes || ["Other"];

  const sel = document.getElementById("equipType");
  sel.innerHTML = `<option value="">— Select Type —</option>` +
    equipTypes.map(t => `<option>${escHtml(t)}</option>`).join("");

  renderTable();
});

// ── STATE ─────────────────────────────────────────────────────────────────
let isAdmin = false;
let pendingCheckin = null;
let allItems = [];
let searchFilter = "";

// ── DOM ───────────────────────────────────────────────────────────────────
const adminBtn      = document.getElementById("adminBtn");
const adminNav      = document.getElementById("adminNav");
const adminPanels   = document.getElementById("adminPanels");
const tabBtns       = document.querySelectorAll(".tab-btn");
const panels = { checkout: document.getElementById("panel-checkout"), checkin: document.getElementById("panel-checkin") };

const modalOverlay  = document.getElementById("modalOverlay");
const codeInput     = document.getElementById("codeInput");
const codeError     = document.getElementById("codeError");
const cancelModal   = document.getElementById("cancelModal");
const confirmModal  = document.getElementById("confirmModal");

const confirmOverlay   = document.getElementById("confirmOverlay");
const confirmText      = document.getElementById("confirmText");
const cancelCheckin    = document.getElementById("cancelCheckin");
const confirmCheckinBtn= document.getElementById("confirmCheckin");

const equipBody    = document.getElementById("equipBody");
const itemCount    = document.getElementById("itemCount");
const actionCol    = document.getElementById("actionCol");
const searchInput  = document.getElementById("searchInput");

const equipNameEl  = document.getElementById("equipName");
const equipTypeEl  = document.getElementById("equipType");
const personNameEl = document.getElementById("personName");
const checkoutBtn  = document.getElementById("checkoutBtn");
const checkoutMsg  = document.getElementById("checkoutMsg");

// ── ADMIN MODAL (basic tier) ──────────────────────────────────────────────
adminBtn.addEventListener("click", () => {
  modalOverlay.classList.remove("hidden");
  codeInput.value = "";
  codeError.classList.add("hidden");
  setTimeout(() => codeInput.focus(), 50);
});
cancelModal.addEventListener("click", () => modalOverlay.classList.add("hidden"));
confirmModal.addEventListener("click", unlock);
codeInput.addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });

function unlock() {
  if (checkBasicPassword(codeInput.value)) {
    isAdmin = true;
    modalOverlay.classList.add("hidden");
    adminBtn.classList.add("hidden");
    adminNav.classList.remove("hidden");
    adminPanels.classList.remove("hidden");
    actionCol.classList.remove("hidden");
    renderTable();
  } else {
    codeError.classList.remove("hidden");
    codeInput.value = "";
    codeInput.focus();
  }
}

// ── TABS ──────────────────────────────────────────────────────────────────
tabBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    tabBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    Object.entries(panels).forEach(([key, el]) => el.classList.toggle("hidden", key !== tab));
  });
});

// ── SEARCH ────────────────────────────────────────────────────────────────
searchInput.addEventListener("input", () => {
  searchFilter = searchInput.value.trim().toLowerCase();
  renderTable();
});

// ── STORAGE ───────────────────────────────────────────────────────────────
// New format: one document per piece of equipment, kept after check-in.
// { v:2, name, type, current:{person,dateOut}|null, needs, history:[] }
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const keyFor = name => "gear_" + encodeURIComponent(name.trim().toLowerCase().replace(/\s+/g, " "));
const gearDoc = id => doc(db, "troops", TROOP_ID, "equipment", id);
const recent = history => (history || []).filter(e => Date.now() - new Date(e.dateIn) < YEAR_MS);

function normalize(id, d) {
  if (d.v === 2) return { ...d, id };
  return { id, name: d.name, type: d.type, needs: null, history: [], legacy: true,
           current: { person: d.person, dateOut: d.dateOut } };
}

// Every write goes through here: converts an old-format doc (legacyId) and
// deletes history entries older than a year.
async function saveGear(name, legacyId, change) {
  await runTransaction(db, async tx => {
    const ref = gearDoc(keyFor(name));
    const snap = await tx.get(ref);
    const old = legacyId ? await tx.get(gearDoc(legacyId)) : null;
    if (old && !old.exists()) throw new Error("This item was already updated. Try again.");
    const o = old ? old.data() : null;
    const rec = snap.exists() ? snap.data()
      : { v: 2, name, type: o?.type || "", current: null, needs: null, history: [] };
    change(rec, o);
    rec.history = recent(rec.history);
    tx.set(ref, { ...rec, authPassword: _sessionCode });
    if (old) tx.delete(gearDoc(legacyId));
  });
}

// ── CHECKOUT ──────────────────────────────────────────────────────────────
function showMsg(text, ok) {
  checkoutMsg.style.color = ok ? "#4A7A28" : "#C0392B";
  checkoutMsg.textContent = text;
}

checkoutBtn.addEventListener("click", async () => {
  const name = equipNameEl.value.trim();
  const type = equipTypeEl.value;
  const person = personNameEl.value.trim();
  if (!name || !type || !person) return showMsg("Please fill in all fields.");
  if (allItems.filter(it => it.current).length >= 100)
    return showMsg("Checkout limit reached. Check in existing equipment before adding more.");

  const matches = allItems.filter(it => keyFor(it.name) === keyFor(name));
  const out = matches.find(it => it.current);
  const flagged = matches.find(it => it.needs);
  if (!out && flagged && !confirm(`"${name}" is marked as needing ${flagged.needs}. Check it out anyway?`)) return;

  checkoutBtn.disabled = true;
  checkoutBtn.textContent = "Saving…";
  try {
    if (out) {
      if (out.legacy) await saveGear(out.name, out.id, (r, o) => {
        if (!r.current) r.current = { person: o.person, dateOut: o.dateOut };
        else throw new Error("Duplicate old entry. Check it in first.");
      });
      showMsg(`"${name}" is already checked out by ${out.current.person}. Check it in first.`);
    } else {
      await saveGear(name, null, r => {
        if (r.current) throw new Error("Someone else just checked this out.");
        Object.assign(r, { name, type, current: { person, dateOut: new Date().toISOString() } });
      });
      equipNameEl.value = equipTypeEl.value = personNameEl.value = "";
      showMsg(`✓ "${name}" checked out successfully.`, true);
    }
  } catch (err) {
    showMsg("Error saving. See console.");
    console.error(err);
  }
  checkoutBtn.disabled = false;
  checkoutBtn.textContent = "Record Checkout";
});

let _sessionCode = "";
codeInput.addEventListener("input", () => { _sessionCode = codeInput.value; });

// ── CHECK-IN ──────────────────────────────────────────────────────────────
const noteEl = document.getElementById("checkinNote");
const needsCheck = document.getElementById("needsCheck");
const needsType = document.getElementById("needsType");
needsCheck.addEventListener("change", () => needsType.classList.toggle("hidden", !needsCheck.checked));

function triggerCheckin(item) {
  pendingCheckin = item;
  confirmText.textContent = `Check in "${item.name}"?`;
  noteEl.value = "";
  needsCheck.checked = false;
  needsType.value = "repair";
  needsType.classList.add("hidden");
  confirmOverlay.classList.remove("hidden");
}
cancelCheckin.addEventListener("click", () => {
  confirmOverlay.classList.add("hidden");
  pendingCheckin = null;
});
confirmCheckinBtn.addEventListener("click", async () => {
  const item = pendingCheckin;
  if (!item) return;
  pendingCheckin = null;
  confirmOverlay.classList.add("hidden");
  const note = noteEl.value.trim();
  const flag = needsCheck.checked ? needsType.value : null;
  try {
    await saveGear(item.name, item.legacy ? item.id : null, (r, o) => {
      const was = o ? { person: o.person, dateOut: o.dateOut } : r.current;
      if (!was) throw new Error("Already checked in.");
      r.history.push({ ...was, dateIn: new Date().toISOString(), note, flag });
      if (!o) r.current = null;
      if (flag) r.needs = flag;
    });
  } catch (err) {
    alert("Error checking in item. See console.");
    console.error(err);
  }
});

async function resolveNeed(item) {
  const done = item.needs === "repair" ? "Repaired" : "Replaced";
  if (!confirm(`Mark "${item.name}" as ${done.toLowerCase()}?`)) return;
  try {
    await saveGear(item.name, null, r => {
      r.needs = null;
      r.history.push({ dateIn: new Date().toISOString(), note: done, resolved: true });
    });
  } catch (err) {
    alert("Error updating item. See console.");
    console.error(err);
  }
}

// ── HISTORY ───────────────────────────────────────────────────────────────
const historyOverlay = document.getElementById("historyOverlay");
document.getElementById("closeHistory").addEventListener("click", () => historyOverlay.classList.add("hidden"));

function showHistory(item) {
  document.getElementById("historyTitle").textContent = item.name;
  const now = item.current
    ? `<article><strong>Out now:</strong> ${escHtml(item.current.person)}, since ${formatDate(item.current.dateOut)}</article>` : "";
  const past = recent(item.history).reverse().map(e => e.resolved
    ? `<article><strong>${escHtml(e.note)}</strong> on ${formatDate(e.dateIn)}</article>`
    : `<article><strong>${escHtml(e.person)}</strong>
${formatDate(e.dateOut)} to ${formatDate(e.dateIn)}${e.flag ? `\nFlagged: needs ${escHtml(e.flag)}` : ""}
${e.note ? escHtml(e.note) : "No notes"}</article>`).join("");
  document.getElementById("historyList").innerHTML = now + (past || "<article>No past check-ins yet.</article>");
  historyOverlay.classList.remove("hidden");
}

// ── RENDER ────────────────────────────────────────────────────────────────
const daysOut = it => it.current ? daysBetween(it.current.dateOut) : -1;
const tier = it => daysOut(it) >= missingDays ? 0 : daysOut(it) >= lateDays ? 1 : 2;
const byUrgency = (a, b) => tier(a) - tier(b) ||
  new Date(a.current?.dateOut || 0) - new Date(b.current?.dateOut || 0) || a.name.localeCompare(b.name);

function addRow(item) {
  const c = item.current;
  const days = daysOut(item);
  const tr = document.createElement("tr");
  tr.dataset.id = item.id;
  tr.tabIndex = 0;
  if (tier(item) < 2) tr.classList.add(tier(item) === 0 ? "warn-red" : "warn-yellow");
  const age = tier(item) < 2 ? ` (${days}d${tier(item) === 0 ? ", overdue!" : ""})` : "";
  const label = c ? "Check In" : item.needs === "repair" ? "Mark Repaired" : item.needs ? "Mark Replaced" : "";
  tr.innerHTML = `
    <td class="equip-name">${escHtml(item.name)}</td>
    <td><span class="equip-type">${escHtml(item.type)}</span></td>
    <td>${c ? escHtml(c.person) : "Not checked out"}</td>
    <td class="date-cell">${c ? formatDate(c.dateOut) + age : ""}</td>
    <td>${isAdmin && label ? `<button class="btn-checkin">${label}</button>` : ""}</td>`;
  tr.querySelector("button")?.addEventListener("click", () => c ? triggerCheckin(item) : resolveNeed(item));
  tr.addEventListener("click", e => { if (!e.target.closest("button")) showHistory(item); });
  tr.addEventListener("keydown", e => { if (e.key === "Enter" && e.target === tr) showHistory(item); });
  equipBody.appendChild(tr);
}

function renderTable() {
  equipBody.innerHTML = "";
  const count = allItems.filter(it => it.current).length;
  itemCount.textContent = `${count} item${count !== 1 ? "s" : ""}`;

  const items = allItems.filter(it => !searchFilter ||
    [it.name, it.type, it.current?.person, ...recent(it.history).map(e => e.person)]
      .some(v => v?.toLowerCase().includes(searchFilter))).sort(byUrgency);

  const groups = [
    ["Needs repair", items.filter(it => it.needs === "repair")],
    ["Needs replacement", items.filter(it => it.needs === "replacement")],
    ["Checked out", items.filter(it => !it.needs && it.current)],
    ["Past equipment", searchFilter ? items.filter(it => !it.needs && !it.current && recent(it.history).length) : []]
  ].filter(([, list]) => list.length);

  if (!groups.length) {
    equipBody.innerHTML = `<tr><td colspan="5" class="empty-state">${
      searchFilter ? "No items match your search." : "No equipment is currently checked out."}</td></tr>`;
    return;
  }
  groups.forEach(([title, list]) => {
    if (groups.length > 1 || title !== "Checked out")
      equipBody.insertAdjacentHTML("beforeend", `<tr class="group-row"><td colspan="5">${title}</td></tr>`);
    list.forEach(addRow);
  });
}

// ── LIVE LISTENER ─────────────────────────────────────────────────────────
// No orderBy: new-format docs have no top-level dateOut and would be hidden.
onSnapshot(collection(db, "troops", TROOP_ID, "equipment"), (snapshot) => {
  allItems = snapshot.docs.map(d => normalize(d.id, d.data()));
  renderTable();
}, (err) => {
  console.error("Firestore error:", err);
  equipBody.innerHTML = `<tr><td colspan="5" class="empty-state">Could not load data.</td></tr>`;
});
