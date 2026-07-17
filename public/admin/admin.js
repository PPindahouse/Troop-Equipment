import {
  collection, addDoc, doc, setDoc, deleteDoc, getDoc, onSnapshot, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  db, TROOP_ID, troopRef, onTroopData, checkAdminPassword, getTroopData, escHtml
} from "/shared/core.js";
import { watchPatrols, watchCategories, watchChuckboxItems } from "../shared/chuckboxData.js";

// ── NAV ───────────────────────────────────────────────────────────────────
document.querySelectorAll(".site-tab").forEach(tab => {
  const page = tab.dataset.page;
  if (page === "equipment") tab.href = `/${TROOP_ID}/`;
  if (page === "chuckboxes") tab.href = `/${TROOP_ID}/chuckboxes/`;
  if (page === "admin") tab.href = `/${TROOP_ID}/admin/`;
});

// ── STATE ─────────────────────────────────────────────────────────────────
let _sessionAdminCode = "";
let isUnlocked = false;
let patrols = [], categories = [], items = [];
let editingItemId = null;

// ── DOM: LOCK SCREEN ──────────────────────────────────────────────────────
const lockedScreen = document.getElementById("lockedScreen");
const adminScreen = document.getElementById("adminScreen");
const adminCodeInput = document.getElementById("adminCodeInput");
const adminCodeError = document.getElementById("adminCodeError");
const adminUnlockBtn = document.getElementById("adminUnlockBtn");

adminUnlockBtn.addEventListener("click", unlock);
adminCodeInput.addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });

function unlock() {
  if (checkAdminPassword(adminCodeInput.value)) {
    _sessionAdminCode = adminCodeInput.value;
    isUnlocked = true;
    lockedScreen.classList.add("hidden");
    adminScreen.classList.remove("hidden");
    populateAllTabs();
  } else {
    adminCodeError.classList.remove("hidden");
    adminCodeInput.value = "";
  }
}

// ── SIDEBAR TABS ──────────────────────────────────────────────────────────
document.querySelectorAll(".sidebar-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".sidebar-tab").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".admin-tab-panel").forEach(p => p.classList.add("hidden"));
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove("hidden");
  });
});

// ── TROOP DATA ────────────────────────────────────────────────────────────
let troop = null;
onTroopData((data) => {
  troop = data;
  document.getElementById("troopTitle").textContent = troop.name || "Troop Equipment Log";
  document.getElementById("troopSub").textContent = `TROOP ${TROOP_ID}`;
  if (isUnlocked) populateAllTabs();
});

function populateAllTabs() {
  populateGeneral();
  populateEquipment();
  populateEmail();
}

// ════════════════════════════════════════════════════════════════════════
// GENERAL TAB
// ════════════════════════════════════════════════════════════════════════
const headerColorInput = document.getElementById("headerColorInput");
const headerColorHex = document.getElementById("headerColorHex");
const saveColorBtn = document.getElementById("saveColorBtn");
const newBasicPassword = document.getElementById("newBasicPassword");
const saveBasicPwBtn = document.getElementById("saveBasicPwBtn");
const newAdminPassword = document.getElementById("newAdminPassword");
const saveAdminPwBtn = document.getElementById("saveAdminPwBtn");
const generalMsg = document.getElementById("generalMsg");

function populateGeneral() {
  headerColorInput.value = troop.headerColor || "#2D5016";
  headerColorHex.textContent = troop.headerColor || "#2D5016";
}
headerColorInput.addEventListener("input", () => { headerColorHex.textContent = headerColorInput.value; });

saveColorBtn.addEventListener("click", async () => {
  await adminWrite({ headerColor: headerColorInput.value });
  flashMsg(generalMsg, "✓ Header color updated.", true);
});

saveBasicPwBtn.addEventListener("click", async () => {
  if (!newBasicPassword.value.trim()) return;
  await adminWrite({ basicPassword: newBasicPassword.value.trim() });
  newBasicPassword.value = "";
  flashMsg(generalMsg, "✓ Basic code updated.", true);
});

saveAdminPwBtn.addEventListener("click", async () => {
  if (!newAdminPassword.value.trim()) return;
  await adminWrite({ adminPassword: newAdminPassword.value.trim() });
  _sessionAdminCode = newAdminPassword.value.trim(); // keep session valid
  newAdminPassword.value = "";
  flashMsg(generalMsg, "✓ Admin password updated. Remember it!", true);
});

// ════════════════════════════════════════════════════════════════════════
// EQUIPMENT TAB
// ════════════════════════════════════════════════════════════════════════
const equipTypeList = document.getElementById("equipTypeList");
const newEquipType = document.getElementById("newEquipType");
const addEquipTypeBtn = document.getElementById("addEquipTypeBtn");
const lateDaysSelect = document.getElementById("lateDaysSelect");
const missingDaysSelect = document.getElementById("missingDaysSelect");
const saveEquipSettingsBtn = document.getElementById("saveEquipSettingsBtn");
const equipMsg = document.getElementById("equipMsg");

let workingEquipTypes = [];

function populateEquipment() {
  workingEquipTypes = [...(troop.equipmentTypes || ["Other"])];
  renderEquipTypeChips();

  lateDaysSelect.innerHTML = Array.from({ length: 14 }, (_, i) => i + 1)
    .map(n => `<option value="${n}">${n} day${n > 1 ? "s" : ""}</option>`).join("");
  lateDaysSelect.value = troop.lateDays ?? 8;

  missingDaysSelect.innerHTML = Array.from({ length: 14 }, (_, i) => i + 1)
    .map(n => `<option value="${n}">${n} day${n > 1 ? "s" : ""} after late</option>`).join("");
  missingDaysSelect.value = troop.missingDaysOffset ?? 6;
}

function renderEquipTypeChips() {
  equipTypeList.innerHTML = workingEquipTypes.map(t => `
    <span class="chip">
      ${escHtml(t)}
      ${t !== "Other" ? `<button class="chip-x" data-type="${escHtml(t)}">✕</button>` : ""}
    </span>
  `).join("");
  equipTypeList.querySelectorAll(".chip-x").forEach(btn => {
    btn.addEventListener("click", () => {
      workingEquipTypes = workingEquipTypes.filter(t => t !== btn.dataset.type);
      renderEquipTypeChips();
    });
  });
}

addEquipTypeBtn.addEventListener("click", () => {
  const val = newEquipType.value.trim();
  if (!val || workingEquipTypes.includes(val)) return;
  workingEquipTypes.splice(workingEquipTypes.length - 1, 0, val); // insert before "Other"
  newEquipType.value = "";
  renderEquipTypeChips();
});

saveEquipSettingsBtn.addEventListener("click", async () => {
  await adminWrite({
    equipmentTypes: workingEquipTypes,
    lateDays: parseInt(lateDaysSelect.value),
    missingDaysOffset: parseInt(missingDaysSelect.value)
  });
  flashMsg(equipMsg, "✓ Equipment settings saved.", true);
});

// ════════════════════════════════════════════════════════════════════════
// CHUCKBOX TAB — patrols, categories, items
// ════════════════════════════════════════════════════════════════════════
const patrolList = document.getElementById("patrolList");
const newPatrolName = document.getElementById("newPatrolName");
const addPatrolBtn = document.getElementById("addPatrolBtn");

const categoryList = document.getElementById("categoryList");
const newCategoryName = document.getElementById("newCategoryName");
const addCategoryBtn = document.getElementById("addCategoryBtn");

const itemAdminList = document.getElementById("itemAdminList");
const itemCountLabel = document.getElementById("itemCountLabel");
const newItemBtn = document.getElementById("newItemBtn");
const chuckboxMsg = document.getElementById("chuckboxMsg");

watchPatrols((data) => { patrols = data; renderPatrolList(); renderItemAdminList(); });
watchCategories((data) => { categories = data; renderCategoryList(); renderItemAdminList(); });
watchChuckboxItems((data) => { items = data; renderItemAdminList(); });

// ── Patrols ───────────────────────────────────────────────────────────────
function renderPatrolList() {
  patrolList.innerHTML = patrols.map(p => `
    <div class="editable-row" data-id="${p.id}">
      <input type="text" class="patrol-name-edit" value="${escHtml(p.name)}" />
      <button class="btn-del-row" data-id="${p.id}" title="Delete patrol">✕</button>
    </div>
  `).join("");

  patrolList.querySelectorAll(".patrol-name-edit").forEach(input => {
    input.addEventListener("change", async () => {
      const id = input.closest(".editable-row").dataset.id;
      await adminSubWrite("patrols", id, { name: input.value.trim() });
    });
  });
  patrolList.querySelectorAll(".btn-del-row").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this patrol? Patrol-exclusive items belonging only to it will move to Other.")) return;
      await deletePatrolCascade(btn.dataset.id);
    });
  });
}

addPatrolBtn.addEventListener("click", async () => {
  const name = newPatrolName.value.trim();
  if (!name) return;
  // Uses the authorized helper, setting isNew to true
  await adminSubWrite("patrols", null, { name, order: Date.now() }, true);
  newPatrolName.value = "";
});

async function deletePatrolCascade(patrolId) {
  const affected = items.filter(it => (it.exclusivePatrolIds || []).includes(patrolId));
  
  // Update affected items first using our authorized helper
  for (const it of affected) {
    const remaining = (it.exclusivePatrolIds || []).filter(p => p !== patrolId);
    if (remaining.length === 0) {
      await adminSubWrite("chuckboxItems", it.id, { exclusivePatrolIds: [], categoryId: "other" });
    } else {
      await adminSubWrite("chuckboxItems", it.id, { exclusivePatrolIds: remaining });
    }
  }

  // To delete the patrol securely, we overwrite it passing the authPassword
  const ref = doc(db, "troops", TROOP_ID, "patrols", patrolId);
  await setDoc(ref, { authPassword: _sessionAdminCode, deleteMe: true }); 
  await deleteDoc(ref); // If rules allow deletion after authorization signature
}

// ── Categories ────────────────────────────────────────────────────────────
function renderCategoryList() {
  const sorted = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  categoryList.innerHTML = sorted.map((c, idx) => `
    <div class="editable-row draggable-row" draggable="${c.id !== 'other'}" data-id="${c.id}">
      <span class="drag-handle">${c.id !== 'other' ? '⠿' : ''}</span>
      <input type="text" class="category-name-edit" value="${escHtml(c.name)}" ${c.id === 'other' ? 'disabled' : ''} />
      ${c.id !== 'other' ? `<button class="btn-del-row" data-id="${c.id}" title="Delete category">✕</button>` : '<span class="locked-tag">locked</span>'}
    </div>
  `).join("");

  categoryList.querySelectorAll(".category-name-edit:not([disabled])").forEach(input => {
    input.addEventListener("change", async () => {
      const id = input.closest(".editable-row").dataset.id;
      await adminSubWrite("categories", id, { name: input.value.trim() });
    });
  });
  categoryList.querySelectorAll(".btn-del-row").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this category? Its items will move to Other.")) return;
      await deleteCategoryCascade(btn.dataset.id);
    });
  });

  attachDragReorder(categoryList, async (orderedIds) => {
    const batch = writeBatch(db);
    orderedIds.forEach((id, idx) => {
      batch.set(doc(db, "troops", TROOP_ID, "categories", id), { 
        order: idx,
        authPassword: _sessionAdminCode // <-- Authorizes the position swap
      }, { merge: true });
    });
    await batch.commit();
  });
}
addCategoryBtn.addEventListener("click", async () => {
  const name = newCategoryName.value.trim();
  if (!name) return;
  await adminSubWrite("categories", null, { name, order: Date.now() }, true);
  newCategoryName.value = "";
});

async function deleteCategoryCascade(categoryId) {
  const affected = items.filter(it => it.categoryId === categoryId);
  
  // Update items belonging to this category
  for (const it of affected) {
    await adminSubWrite("chuckboxItems", it.id, { categoryId: "other" });
  }

  // Overwrite category securely passing the validation password before removing
  const ref = doc(db, "troops", TROOP_ID, "categories", categoryId);
  await setDoc(ref, { authPassword: _sessionAdminCode, deleteMe: true });
  await deleteDoc(ref);
}

function attachDragReorder(container, onReorder) {
  let dragEl = null;
  container.querySelectorAll(".draggable-row[draggable='true']").forEach(row => {
    row.addEventListener("dragstart", () => { dragEl = row; row.classList.add("dragging"); });
    row.addEventListener("dragend", () => { row.classList.remove("dragging"); });
    row.addEventListener("dragover", (e) => {
      e.preventDefault();
      const after = getDragAfterElement(container, e.clientY);
      if (!dragEl) return;
      if (after == null) container.appendChild(dragEl);
      else container.insertBefore(dragEl, after);
    });
  });
  container.addEventListener("drop", () => {
    const ids = [...container.querySelectorAll(".editable-row")].map(r => r.dataset.id);
    onReorder(ids);
  });
}
function getDragAfterElement(container, y) {
  const els = [...container.querySelectorAll(".draggable-row[draggable='true']:not(.dragging)")];
  return els.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) return { offset, element: child };
    return closest;
  }, { offset: -Infinity }).element;
}

// ── Items ─────────────────────────────────────────────────────────────────
function renderItemAdminList() {
  itemCountLabel.textContent = `(${items.length} / 150)`;
  itemAdminList.innerHTML = items.map(it => {
    const isExclusive = (it.exclusivePatrolIds || []).length > 0;
    return `
    <div class="item-admin-card ${isExclusive ? "exclusive-aura" : ""}" data-id="${it.id}">
      <span class="item-admin-emoji">${it.emoji}</span>
      <span class="item-admin-name">${escHtml(it.name)}${it.quantity > 1 ? ` ×${it.quantity}` : ""}</span>
      <span class="item-admin-meta">${isExclusive ? "Patrol Exclusive" : (categories.find(c => c.id === it.categoryId)?.name || "Other")}</span>
    </div>`;
  }).join("");

  itemAdminList.querySelectorAll(".item-admin-card").forEach(card => {
    card.addEventListener("click", () => openItemEditor(card.dataset.id));
  });
}

newItemBtn.addEventListener("click", () => openItemEditor(null));

// ── Item editor modal ────────────────────────────────────────────────────
const itemEditorOverlay = document.getElementById("itemEditorOverlay");
const itemEditorTitle = document.getElementById("itemEditorTitle");
const itemEmojiBtn = document.getElementById("itemEmojiBtn");
const itemEmojiDisplay = document.getElementById("itemEmojiDisplay");
const itemEmojiInput = document.getElementById("itemEmojiInput");
const itemNameInput = document.getElementById("itemNameInput");
const itemQtyInput = document.getElementById("itemQtyInput");
const itemConsumableInput = document.getElementById("itemConsumableInput");
const itemCategoryInput = document.getElementById("itemCategoryInput");
const itemPatrolCheckboxes = document.getElementById("itemPatrolCheckboxes");
const itemEditorMsg = document.getElementById("itemEditorMsg");
const deleteItemBtn = document.getElementById("deleteItemBtn");
const cancelItemEditor = document.getElementById("cancelItemEditor");
const saveItemBtn = document.getElementById("saveItemBtn");

function openItemEditor(itemId) {
  editingItemId = itemId;
  const existing = itemId ? items.find(i => i.id === itemId) : null;

  itemEditorTitle.textContent = existing ? "Edit Item" : "New Item";
  itemEmojiDisplay.textContent = existing?.emoji || "🍳";
  itemEmojiInput.value = existing?.emoji || "";
  itemNameInput.value = existing?.name || "";
  itemQtyInput.value = existing?.quantity || 1;
  itemConsumableInput.checked = !!existing?.isConsumable;
  itemQtyInput.disabled = itemConsumableInput.checked;

  itemCategoryInput.innerHTML = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(c => `<option value="${c.id}">${escHtml(c.name)}</option>`).join("");
  itemCategoryInput.value = existing?.categoryId || "other";

  itemPatrolCheckboxes.innerHTML = patrols.map(p => `
    <label class="chip checkbox-chip">
      <input type="checkbox" value="${p.id}" ${existing?.exclusivePatrolIds?.includes(p.id) ? "checked" : ""} />
      ${escHtml(p.name)}
    </label>
  `).join("");

  deleteItemBtn.classList.toggle("hidden", !existing);
  itemEditorMsg.textContent = "";
  itemEditorOverlay.classList.remove("hidden");
}

itemEmojiBtn.addEventListener("click", () => itemEmojiInput.focus());
itemEmojiInput.addEventListener("input", () => {
  itemEmojiDisplay.textContent = itemEmojiInput.value.trim() || "🍳";
});
itemConsumableInput.addEventListener("change", () => {
  itemQtyInput.disabled = itemConsumableInput.checked;
  if (itemConsumableInput.checked) itemQtyInput.value = 1;
});
cancelItemEditor.addEventListener("click", () => itemEditorOverlay.classList.add("hidden"));

saveItemBtn.addEventListener("click", async () => {
  const name = itemNameInput.value.trim();
  const emoji = itemEmojiInput.value.trim();
  if (!name || !emoji) {
    itemEditorMsg.style.color = "#C0392B";
    itemEditorMsg.textContent = "Name and emoji are required.";
    return;
  }
  if (!editingItemId && items.length >= 150) {
    itemEditorMsg.style.color = "#C0392B";
    itemEditorMsg.textContent = "150-item limit reached. Delete an item first.";
    return;
  }

  const exclusivePatrolIds = [...itemPatrolCheckboxes.querySelectorAll("input:checked")].map(i => i.value);
  const isExclusive = exclusivePatrolIds.length > 0;

  const payload = {
    name, emoji,
    quantity: itemConsumableInput.checked ? 1 : parseInt(itemQtyInput.value),
    isConsumable: itemConsumableInput.checked,
    exclusivePatrolIds,
    categoryId: isExclusive ? null : itemCategoryInput.value,
    order: editingItemId ? undefined : Date.now()
  };
  Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);

  await adminSubWrite("chuckboxItems", editingItemId, payload, !editingItemId);
  itemEditorOverlay.classList.add("hidden");
});

deleteItemBtn.addEventListener("click", async () => {
  if (!editingItemId) return;
  if (!confirm("Delete this item permanently?")) return;
  await deleteDoc(doc(db, "troops", TROOP_ID, "chuckboxItems", editingItemId));
  itemEditorOverlay.classList.add("hidden");
});

// ════════════════════════════════════════════════════════════════════════
// EMAIL TAB
// ════════════════════════════════════════════════════════════════════════
const checkinEmailEnabled = document.getElementById("checkinEmailEnabled");
const weeklyEmailEnabled = document.getElementById("weeklyEmailEnabled");
const weeklyDaySelect = document.getElementById("weeklyDaySelect");
const recipientList = document.getElementById("recipientList");
const newRecipientEmail = document.getElementById("newRecipientEmail");
const addRecipientBtn = document.getElementById("addRecipientBtn");
const saveEmailSettingsBtn = document.getElementById("saveEmailSettingsBtn");
const emailMsg = document.getElementById("emailMsg");
const sendCheckinEmailBtn = document.getElementById("sendCheckinEmailBtn");
const sendWeeklyEmailBtn = document.getElementById("sendWeeklyEmailBtn");

let workingRecipients = [];

function populateEmail() {
  const es = troop.emailSettings || {};
  checkinEmailEnabled.checked = !!es.checkinEmailEnabled;
  weeklyEmailEnabled.checked = !!es.weeklyEmailEnabled;
  weeklyDaySelect.value = es.weeklyDay || "Sunday";
  workingRecipients = [...(es.recipients || [])];
  renderRecipientChips();
}

function renderRecipientChips() {
  recipientList.innerHTML = workingRecipients.map(r => `
    <span class="chip">${escHtml(r)} <button class="chip-x" data-email="${escHtml(r)}">✕</button></span>
  `).join("") || `<span class="checkin-hint">No recipients yet.</span>`;

  recipientList.querySelectorAll(".chip-x").forEach(btn => {
    btn.addEventListener("click", () => {
      workingRecipients = workingRecipients.filter(r => r !== btn.dataset.email);
      renderRecipientChips();
    });
  });
}

addRecipientBtn.addEventListener("click", () => {
  const val = newRecipientEmail.value.trim();
  if (!val || workingRecipients.includes(val)) return;
  workingRecipients.push(val);
  newRecipientEmail.value = "";
  renderRecipientChips();
});

saveEmailSettingsBtn.addEventListener("click", async () => {
  await adminWrite({
    emailSettings: {
      checkinEmailEnabled: checkinEmailEnabled.checked,
      weeklyEmailEnabled: weeklyEmailEnabled.checked,
      weeklyDay: weeklyDaySelect.value,
      recipients: workingRecipients
    }
  });
  flashMsg(emailMsg, "✓ Email settings saved.", true);
});

// Manual send buttons — call Resend directly from the client for now.
// NOTE: this requires a Resend API key, which CANNOT be safely kept secret
// in client-side JS. See full explanation in chat response below this file.
sendCheckinEmailBtn.addEventListener("click", () => {
  alert("Sorry, Work In Progress.");
});
sendWeeklyEmailBtn.addEventListener("click", () => {
  alert("Sorry, Work In Progress.");
});

// ════════════════════════════════════════════════════════════════════════
// HELPERS
// ════════════════════════════════════════════════════════════════════════
async function adminWrite(fields) {
  await setDoc(troopRef, { ...fields, authPassword: _sessionAdminCode }, { merge: true });
}
async function adminSubWrite(subcol, id, fields, isNew = false) {
  const ref = isNew
    ? doc(collection(db, "troops", TROOP_ID, subcol))
    : doc(db, "troops", TROOP_ID, subcol, id);
  await setDoc(ref, { ...fields, authPassword: _sessionAdminCode }, { merge: true });
}
function flashMsg(el, text, ok) {
  el.style.color = ok ? "#4A7A28" : "#C0392B";
  el.textContent = text;
  setTimeout(() => { el.textContent = ""; }, 3500);
}
