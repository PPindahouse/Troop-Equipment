import {
  collection, addDoc, deleteDoc, doc, onSnapshot, query, orderBy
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

// ── CHECKOUT ──────────────────────────────────────────────────────────────
checkoutBtn.addEventListener("click", async () => {
  const name = equipNameEl.value.trim();
  const type = equipTypeEl.value;
  const person = personNameEl.value.trim();

  if (!name || !type || !person) {
    checkoutMsg.style.color = "#C0392B";
    checkoutMsg.textContent = "Please fill in all fields.";
    return;
  }

  checkoutBtn.disabled = true;
  checkoutBtn.textContent = "Saving…";

  try {
    if (allItems.length >= 100) { // change 50 to whatever your limit is
      checkoutMsg.style.color = "#C0392B";
      checkoutMsg.textContent = "Checkout limit reached. Check in existing equipment before adding more.";
      checkoutBtn.disabled = false;
      checkoutBtn.textContent = "Record Checkout";
      return;
    }
    await addDoc(collection(db, "troops", TROOP_ID, "equipment"), {
      name, type, person,
      dateOut: new Date().toISOString(),
      authPassword: codeInputValueOrSession()
    });
    equipNameEl.value = "";
    equipTypeEl.value = "";
    personNameEl.value = "";
    checkoutMsg.style.color = "#4A7A28";
    checkoutMsg.textContent = `✓ "${name}" checked out successfully.`;
    setTimeout(() => { checkoutMsg.textContent = ""; }, 4000);
  } catch (err) {
    checkoutMsg.style.color = "#C0392B";
    checkoutMsg.textContent = "Error saving. See console.";
    console.error(err);
  }

  checkoutBtn.disabled = false;
  checkoutBtn.textContent = "Record Checkout";
});

// Since the password modal clears its input after unlocking, we keep the
// last-verified code in memory for the session so writes can include it
// (Firestore rules check this value against the troop doc on every write).
let _sessionCode = "";
codeInput.addEventListener("input", () => { _sessionCode = codeInput.value; });
function codeInputValueOrSession() { return _sessionCode; }

// ── CHECK-IN CONFIRM ──────────────────────────────────────────────────────
cancelCheckin.addEventListener("click", () => {
  confirmOverlay.classList.add("hidden");
  pendingCheckin = null;
});
confirmCheckinBtn.addEventListener("click", async () => {
  if (!pendingCheckin) return;
  confirmOverlay.classList.add("hidden");
  try {
    await deleteDoc(doc(db, "troops", TROOP_ID, "equipment", pendingCheckin.id));
  } catch (err) {
    alert("Error checking in item. See console.");
    console.error(err);
  }
  pendingCheckin = null;
});
function triggerCheckin(id, name) {
  pendingCheckin = { id, name };
  confirmText.textContent = `Check in "${name}"? This will remove it from the log.`;
  confirmOverlay.classList.remove("hidden");
}

// ── RENDER ────────────────────────────────────────────────────────────────
// Sort order: overdue(red) > late(yellow) > normal, oldest→newest within each group.
function sortItems(items) {
  function tier(it) {
    const d = daysBetween(it.dateOut);
    if (d >= missingDays) return 0; // red, highest priority
    if (d >= lateDays) return 1;    // yellow
    return 2;                        // normal
  }
  return [...items].sort((a, b) => {
    const ta = tier(a), tb = tier(b);
    if (ta !== tb) return ta - tb;
    return new Date(a.dateOut) - new Date(b.dateOut); // oldest first within tier
  });
}

function renderTable() {
  equipBody.innerHTML = "";
  let items = sortItems(allItems);

  if (searchFilter) {
    items = items.filter(it =>
      it.name.toLowerCase().includes(searchFilter) ||
      it.person.toLowerCase().includes(searchFilter) ||
      it.type.toLowerCase().includes(searchFilter)
    );
  }

  itemCount.textContent = `${allItems.length} item${allItems.length !== 1 ? "s" : ""}`;

  if (items.length === 0) {
    equipBody.innerHTML = `<tr><td colspan="5" class="empty-state">${
      allItems.length === 0 ? "No equipment is currently checked out." : "No items match your search."
    }</td></tr>`;
    return;
  }

  items.forEach(item => {
    const days = daysBetween(item.dateOut);
    const ageClass = days >= missingDays ? "warn-red" : days >= lateDays ? "warn-yellow" : "";
    const tr = document.createElement("tr");
    if (ageClass) tr.classList.add(ageClass);

    const ageSuffix = days >= missingDays
      ? ` <span style="font-size:0.78rem">(${days}d — overdue!)</span>`
      : days >= lateDays
        ? ` <span style="font-size:0.78rem">(${days}d)</span>`
        : "";

    tr.innerHTML = `
      <td class="equip-name">${escHtml(item.name)}</td>
      <td><span class="equip-type">${escHtml(item.type)}</span></td>
      <td>${escHtml(item.person)}</td>
      <td class="date-cell">${formatDate(item.dateOut)}${ageSuffix}</td>
      <td>${isAdmin ? `<button class="btn-checkin" data-id="${item.id}" data-name="${escHtml(item.name)}">Check In</button>` : ""}</td>
    `;
    equipBody.appendChild(tr);
  });

  if (isAdmin) {
    equipBody.querySelectorAll(".btn-checkin").forEach(btn => {
      btn.addEventListener("click", () => triggerCheckin(btn.dataset.id, btn.dataset.name));
    });
  }
}

// ── LIVE LISTENER ─────────────────────────────────────────────────────────
const q = query(collection(db, "troops", TROOP_ID, "equipment"), orderBy("dateOut", "asc"));
onSnapshot(q, (snapshot) => {
  allItems = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
  renderTable();
}, (err) => {
  console.error("Firestore error:", err);
  equipBody.innerHTML = `<tr><td colspan="5" class="empty-state">Could not load data.</td></tr>`;
});
