import {
  collection, addDoc, doc, setDoc, deleteDoc, onSnapshot, query, orderBy, getDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  db, TROOP_ID, onTroopData, checkBasicPassword, escHtml, formatDate, formatDateShort
} from "../shared/core.js";
import {
  watchPatrols, watchCategories, watchChuckboxItems,
  STATUS_META, STATUS_CYCLE_REGULAR, STATUS_CYCLE_CONSUMABLE,
  missingLabel, itemBelongsTo, isPatrolExclusive, getCycleFor
} from "../shared/chuckboxData.js";

// ── NAV ───────────────────────────────────────────────────────────────────
document.querySelectorAll(".site-tab").forEach(tab => {
  const page = tab.dataset.page;
  if (page === "equipment") tab.href = `/${TROOP_ID}/`;
  if (page === "chuckboxes") tab.href = `/${TROOP_ID}/chuckboxes/`;
  if (page === "admin") tab.href = `/${TROOP_ID}/admin/`;
});

// ── STATE ─────────────────────────────────────────────────────────────────
let isAdmin = false;
let _sessionCode = "";
let currentPatrolId = null;
let patrols = [];
let categories = [];
let items = [];
let committedStatus = {}; // last saved chuckboxStatus doc for current patrol
let outings = [];

// draft is the ONLY thing the admin edits while in check-in mode.
// It starts as a fresh "all neutral" copy and is discarded on cancel.
let draft = null; // { itemId: {status, missingCount} }
let draftComment = "";
let draftLeaderName = "";
let draftOutingId = "";
let draftNewOuting = "";

// ── DOM ───────────────────────────────────────────────────────────────────
const adminBtn = document.getElementById("adminBtn");
const adminNav = document.getElementById("adminNav");
const saveBtn = document.getElementById("saveBtn");
const cancelDraftBtn = document.getElementById("cancelDraftBtn");
const patrolSelect = document.getElementById("patrolSelect");
const lastUpdatedEl = document.getElementById("lastUpdated");

const patrolLoggerUI = document.getElementById("patrolLoggerUI");
const patrolLeaderInput = document.getElementById("patrolLeaderInput");
const outingSelect = document.getElementById("outingSelect");
const newOutingInput = document.getElementById("newOutingInput");
const outingTypeSelect   = document.getElementById("outingTypeSelect");
const existingOutingGroup = document.getElementById("existingOutingGroup");
const newOutingGroup     = document.getElementById("newOutingGroup");
const checkinDateGroup   = document.getElementById("checkinDateGroup");
const checkinDateInput   = document.getElementById("checkinDateInput");
const outingValidationMsg = document.getElementById("outingValidationMsg");
const commentBox = document.getElementById("commentBox");
const commentText = document.getElementById("commentText");
const commentEditor = document.getElementById("commentEditor");
const commentInput = document.getElementById("commentInput");

const itemGridContainer = document.getElementById("itemGridContainer");
const tooltip = document.getElementById("itemTooltip");

const patrolLogBody = document.getElementById("patrolLogBody");
const plActionHead = document.getElementById("plActionHead");

const modalOverlay = document.getElementById("modalOverlay");
const codeInput = document.getElementById("codeInput");
const codeError = document.getElementById("codeError");
const cancelModal = document.getElementById("cancelModal");
const confirmModal = document.getElementById("confirmModal");

const incompleteOverlay = document.getElementById("incompleteOverlay");
const incompleteText = document.getElementById("incompleteText");
const closeIncomplete = document.getElementById("closeIncomplete");

// ── TROOP SETTINGS ────────────────────────────────────────────────────────
onTroopData((troop) => {
  document.getElementById("troopTitle").textContent = troop.name || "Troop Equipment Log";
  document.getElementById("troopSub").textContent = `TROOP ${TROOP_ID}`;
});

// ── HASH ROUTING: #patrolId ───────────────────────────────────────────────
function patrolFromHash() {
  const hash = decodeURIComponent(location.hash.replace("#", "")).trim().toLowerCase();
  const match = patrols.find(p => p.id.toLowerCase() === hash || p.name.toLowerCase() === hash);
  return match ? match.id : (patrols[0]?.id || null);
}

outingTypeSelect.addEventListener("change", () => {
  const val = outingTypeSelect.value;
  existingOutingGroup.classList.toggle("hidden", val !== "existing");
  newOutingGroup.classList.toggle("hidden", val !== "new");
  checkinDateGroup.classList.toggle("hidden", val !== "checkin");
  if (val === "checkin") {
    checkinDateInput.value = new Date().toISOString().split("T")[0]; // default to today
  }
});

watchPatrols((data) => {
  patrols = data;
  patrolSelect.innerHTML = patrols.map(p => `<option value="${p.id}">${escHtml(p.name)}</option>`).join("");
  if (!currentPatrolId) currentPatrolId = patrolFromHash();
  patrolSelect.value = currentPatrolId;
  subscribeToPatrolStatus();
  renderItems();
  renderPatrolLog();
});

watchCategories((data) => { categories = data; renderItems(); });
watchChuckboxItems((data) => { items = data; renderItems(); });

patrolSelect.addEventListener("change", () => {
  if (isAdmin && draft) {
    if (!confirm("Switching chuckboxes will discard your unsaved check-in. Continue?")) {
      patrolSelect.value = currentPatrolId;
      return;
    }
    exitCheckInMode();
  }
  currentPatrolId = patrolSelect.value;
  history.replaceState(null, "", "#" + currentPatrolId);
  subscribeToPatrolStatus();
  renderItems();
  renderPatrolLog();
});

// ── PASSWORD MODAL ────────────────────────────────────────────────────────
adminBtn.addEventListener("click", () => {
  if (isAdmin) { exitCheckInMode(); return; }
  modalOverlay.classList.remove("hidden");
  codeInput.value = "";
  codeError.classList.add("hidden");
  setTimeout(() => codeInput.focus(), 50);
});
cancelModal.addEventListener("click", () => modalOverlay.classList.add("hidden"));
confirmModal.addEventListener("click", unlock);
codeInput.addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });
codeInput.addEventListener("input", () => { _sessionCode = codeInput.value; });

function unlock() {
  if (checkBasicPassword(codeInput.value)) {
    _sessionCode = codeInput.value;
    isAdmin = true;
    modalOverlay.classList.add("hidden");
    adminBtn.textContent = "Cancel Check-In";
    adminNav.classList.remove("hidden");
    patrolLoggerUI.classList.remove("hidden");
    plActionHead.classList.remove("hidden");
    enterCheckInMode();
  } else {
    codeError.classList.remove("hidden");
    codeInput.value = "";
    codeInput.focus();
  }
}

cancelDraftBtn.addEventListener("click", () => {
  if (confirm("Discard this check-in? Nothing will be saved.")) exitCheckInMode();
});

function exitCheckInMode() {
  isAdmin = false;
  draft = null;
  draftComment = "";
  draftLeaderName = "";
  draftOutingId = "";
  draftNewOuting = "";
  adminBtn.textContent = "Check Items";
  adminNav.classList.add("hidden");
  patrolLoggerUI.classList.add("hidden");
  plActionHead.classList.add("hidden");
  patrolLeaderInput.value = "";
  newOutingInput.value = "";
  renderComment();
  renderItems();
  renderPatrolLog();
  outingTypeSelect.value = "";
  existingOutingGroup.classList.add("hidden");
  newOutingGroup.classList.add("hidden");
  checkinDateGroup.classList.add("hidden");
  checkinDateInput.value = "";
  outingValidationMsg.textContent = "";
}

// ── ENTER CHECK-IN: build a fresh ALL-NEUTRAL draft, nothing written yet ──
function enterCheckInMode() {
  const relevant = items.filter(it => itemBelongsTo(it, currentPatrolId));
  draft = {};
  relevant.forEach(it => { draft[it.id] = { status: "neutral", missingCount: 1 }; });
  draftComment = committedStatus.comment || "";
  commentInput.value = draftComment;
  renderComment();
  renderItems();
  updateSaveButtonState();
  populateOutingSelect();
  draftComment = ""; // always start fresh
  commentInput.value = "";
}

// ── FIRESTORE: COMMITTED CHUCKBOX STATUS (read-only until submit) ────────
let unsubStatus = null;
function subscribeToPatrolStatus() {
  if (unsubStatus) unsubStatus();
  if (!currentPatrolId) return;
  const ref = doc(db, "troops", TROOP_ID, "chuckboxStatus", currentPatrolId);
  unsubStatus = onSnapshot(ref, (snap) => {
    committedStatus = snap.exists() ? snap.data() : { statuses: {}, comment: "", updatedAt: null };
    renderLastUpdated();
    if (!isAdmin) renderComment();
    if (!isAdmin) renderItems();
  });
}

function renderLastUpdated() {
  if (!committedStatus.updatedAt) {
    lastUpdatedEl.textContent = "Last updated: never";
    return;
  }
  const d = new Date(committedStatus.updatedAt);
  lastUpdatedEl.textContent = "Last updated: " + d.toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
  });
}

// ── COMMENT ───────────────────────────────────────────────────────────────
function renderComment() {
  if (isAdmin) {
    commentBox.classList.add("hidden");
    commentEditor.classList.remove("hidden");
  } else {
    commentEditor.classList.add("hidden");
    const comment = committedStatus.comment || "";
    if (comment.trim()) {
      commentText.textContent = comment;
      commentBox.classList.remove("hidden");
    } else {
      commentBox.classList.add("hidden");
    }
  }
}
commentInput.addEventListener("input", () => { draftComment = commentInput.value; });

// ── ITEM GRID (grouped by category, patrol-exclusive items get an aura) ──
function renderItems() {
  itemGridContainer.innerHTML = "";
  if (!currentPatrolId) return;

  const relevant = items.filter(it => itemBelongsTo(it, currentPatrolId));
  const exclusiveItems = relevant.filter(isPatrolExclusive);
  const categorized = relevant.filter(it => !isPatrolExclusive(it));

  const sortedCats = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  sortedCats.forEach(cat => {
    const inCat = categorized.filter(it => (it.categoryId || "other") === cat.id);
    if (inCat.length === 0) return;
    itemGridContainer.appendChild(buildCategorySection(cat.name, inCat));
  });

  if (exclusiveItems.length > 0) {
    const patrolName = patrols.find(p => p.id === currentPatrolId)?.name || "";
    itemGridContainer.appendChild(buildCategorySection(`${patrolName} Exclusive`, exclusiveItems, true));
  }

  if (relevant.length === 0) {
    itemGridContainer.innerHTML = `<p class="empty-state" style="padding:20px;">No items configured for this chuckbox yet.</p>`;
  }
}

function buildCategorySection(title, itemList, isExclusiveSection = false) {
  const section = document.createElement("div");
  section.className = "item-category-section";
  section.innerHTML = `<h3 class="item-category-title">${escHtml(title)}</h3>`;
  const grid = document.createElement("div");
  grid.className = "item-grid";

  itemList.forEach(item => {
    const state = getDisplayState(item);
    const meta = STATUS_META[state.status] || STATUS_META.neutral;
    const btn = document.createElement("div");
    btn.className = `item-btn status-${meta.color}` + (isAdmin ? " admin-editable" : "") + (isExclusiveSection ? " exclusive-aura" : "");
    btn.tabIndex = 0;
    btn.setAttribute("role", "button");

    const displayStatus = (state.status === "missing" && item.quantity > 1)
      ? `Missing x${state.missingCount || 1}`
      : meta.label;

    btn.innerHTML = `
      <span class="item-btn-name">${escHtml(item.name)}${item.quantity > 1 ? ` (${item.quantity})` : ""}</span>
      <span class="item-btn-emoji">${item.emoji}</span>
      <span class="item-btn-status">${escHtml(displayStatus)}</span>
    `;

    attachTooltipHandlers(btn, item);

    if (isAdmin) {
      let holdFired = false;
      btn.addEventListener("click", () => {
        if (holdFired) { holdFired = false; return; }
        cycleStatus(item);
      });
      btn._setHoldFired = (v) => { holdFired = v; };
    }

    grid.appendChild(btn);
  });

  section.appendChild(grid);
  return section;
}

function getDisplayState(item) {
  if (isAdmin && draft) return draft[item.id] || { status: "neutral", missingCount: 1 };
  const saved = (committedStatus.statuses || {})[item.id];
  return saved || { status: "checked", missingCount: 1 }; // pre-first-checkin default display
}

function cycleStatus(item) {
  const cycle = getCycleFor(item);
  const state = draft[item.id] || { status: "neutral", missingCount: 1 };
  const currentIdx = cycle.indexOf(state.status);
  const nextStatus = cycle[(currentIdx + 1) % cycle.length];

  let nextMissingCount = state.missingCount || 1;

  // If we're already on "missing" and item has quantity > 1,
  // cycle through missing counts before moving to the next status.
  if (state.status === "missing" && item.quantity > 1) {
    if (state.missingCount < item.quantity) {
      // Stay on "missing", just increment the count
      draft[item.id] = { status: "missing", missingCount: state.missingCount + 1 };
      renderItems();
      updateSaveButtonState();
      return;
    } else {
      // Exhausted all missing counts, move to next status, reset count
      nextMissingCount = 1;
    }
  }

  draft[item.id] = { status: nextStatus, missingCount: nextMissingCount };
  renderItems();
  updateSaveButtonState();
}

function updateSaveButtonState() {
  if (!draft) { saveBtn.disabled = true; return; }
  const allSet = Object.values(draft).every(s => s.status !== "neutral");
  saveBtn.disabled = !allSet;
  appendMissingItemsToComment();
}

function appendMissingItemsToComment() {
  const relevant = items.filter(it => itemBelongsTo(it, currentPatrolId));
  const nonChecked = relevant.filter(it => {
    const s = draft[it.id];
    return s && s.status !== "neutral" && s.status !== "checked";
  });

  // Build the auto-generated suffix
  let suffix = "";
  if (nonChecked.length > 0) {
    const lines = nonChecked.map(it => {
      const s = draft[it.id];
      const label = (s.status === "missing" && it.quantity > 1)
        ? `Missing x${s.missingCount}`
        : STATUS_META[s.status]?.label || s.status;
      return `• ${it.name}: ${label}`;
    });
    suffix = "\n\n--- Item Issues ---\n" + lines.join("\n");
  }

  // Store the user's manual text separately so we never clobber it
  const manualPart = commentInput.value.split("\n\n--- Item Issues ---")[0];
  const combined = manualPart + suffix;
  draftComment = combined;
  commentInput.value = combined;
}

// ── TOOLTIP ───────────────────────────────────────────────────────────────
let holdTimer = null;
function attachTooltipHandlers(btn, item) {
  const getText = () => {
    const s = getDisplayState(item);
    const m = STATUS_META[s.status] || STATUS_META.neutral;
    return m.describe(item);
  };
  btn.addEventListener("mouseenter", (e) => showTooltip(getText(), e));
  btn.addEventListener("mousemove", (e) => positionTooltip(e));
  btn.addEventListener("mouseleave", hideTooltip);

  btn.addEventListener("touchstart", (e) => {
    if (btn._setHoldFired) btn._setHoldFired(false);
    holdTimer = setTimeout(() => {
      const touch = e.touches[0];
      showTooltip(getText(), { clientX: touch.clientX, clientY: touch.clientY });
      if (btn._setHoldFired) btn._setHoldFired(true);
      if (navigator.vibrate) navigator.vibrate(8);
    }, 420);
  }, { passive: true });
  btn.addEventListener("touchend", () => { clearTimeout(holdTimer); hideTooltip(); });
  btn.addEventListener("touchmove", () => { clearTimeout(holdTimer); hideTooltip(); });
}
function showTooltip(text, evt) {
  tooltip.textContent = text;
  tooltip.classList.add("visible");
  positionTooltip(evt);
}
function positionTooltip(evt) {
  const padding = 14;
  let x = evt.clientX + padding, y = evt.clientY + padding;
  const rect = tooltip.getBoundingClientRect();
  if (x + rect.width > window.innerWidth - 8) x = evt.clientX - rect.width - padding;
  if (y + rect.height > window.innerHeight - 8) y = evt.clientY - rect.height - padding;
  tooltip.style.left = x + "px";
  tooltip.style.top = y + "px";
}
function hideTooltip() { tooltip.classList.remove("visible"); }

// ── SUBMIT CHECK-IN ───────────────────────────────────────────────────────
saveBtn.addEventListener("click", async () => {
  const relevant = items.filter(it => itemBelongsTo(it, currentPatrolId));
  const incomplete = relevant.filter(it => !draft[it.id] || draft[it.id].status === "neutral");
  // Validate patrol leader + outing selection
  const leaderName = patrolLeaderInput.value.trim();
  const outingType = outingTypeSelect.value;
  const newOuting  = newOutingInput.value.trim();

  if (!leaderName || !outingType) {
  outingValidationMsg.textContent = "Please fill in a patrol leader and outing before submitting.";
  return;
  }
  if (outingType === "new" && !newOuting) {
  outingValidationMsg.textContent = "Please enter a name for the new outing.";
  return;
  }
  if (outingType === "existing" && !draftOutingId) {
  outingValidationMsg.textContent = "Please select an existing outing.";
  return;
  }
  outingValidationMsg.textContent = "";
  if (incomplete.length > 0) {
    incompleteText.textContent = `${incomplete.length} item(s) still need a status: ${incomplete.map(i => i.name).join(", ")}`;
    incompleteOverlay.classList.remove("hidden");
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = "Saving…";

  try {
    const now = outingType === "checkin"
  ? new Date(checkinDateInput.value).toISOString()
  : new Date().toISOString();

// Write chuckbox status
const ref = doc(db, "troops", TROOP_ID, "chuckboxStatus", currentPatrolId);
await setDoc(ref, {
  statuses: draft,
  comment: draftComment,
  updatedAt: now,
  authPassword: _sessionCode
});

if (outingType === "checkin") {
  // Chuck Box Check-In IS the outing — one entry, marked distinctly
  await addDoc(collection(db, "troops", TROOP_ID, "outings"), {
    isChuckboxCheckin: true,
    chuckboxCheckinFor: currentPatrolId,
    outing: null,
    leaders: { [currentPatrolId]: leaderName },
    date: now,
    order: new Date(now).getTime(),
    authPassword: _sessionCode
  });
} else if (outingType === "new") {
  const leaders = {};
  patrols.forEach(p => leaders[p.id] = "");
  leaders[currentPatrolId] = leaderName;
  await addDoc(collection(db, "troops", TROOP_ID, "outings"), {
    isChuckboxCheckin: false,
    outing: newOuting,
    leaders,
    date: now,
    order: Date.now(),
    authPassword: _sessionCode
  });
} else if (outingType === "existing") {
  const existing = outings.find(o => o.id === draftOutingId);
  const leaders = { ...(existing?.leaders || {}), [currentPatrolId]: leaderName };
  await setDoc(
    doc(db, "troops", TROOP_ID, "outings", draftOutingId),
    { leaders, authPassword: _sessionCode },
    { merge: true }
  );
}
    exitCheckInMode();
  } catch (err) {
    alert("Error saving check-in. See console.");
    console.error(err);
  }

  saveBtn.disabled = false;
  saveBtn.textContent = "Submit Check-In";
});
closeIncomplete.addEventListener("click", () => incompleteOverlay.classList.add("hidden"));

// ── OUTING SELECT (for optional patrol leader logging during check-in) ───
function populateOutingSelect() {
  const realOutings = outings.filter(o => !o.isChuckboxCheckin);
  outingSelect.innerHTML = `<option value="">— Select Recent Outing —</option>` +
    realOutings.map(o => `<option value="${o.id}">${escHtml(o.outing)}</option>`).join("");
}
outingSelect.addEventListener("change", () => { draftOutingId = outingSelect.value; });
newOutingInput.addEventListener("input", () => { draftNewOuting = newOutingInput.value; });

// ── PATROL LEADER LOG (shared across patrols; chuckbox check-ins shown distinctly) ──
const outingsQ = query(collection(db, "troops", TROOP_ID, "outings"), orderBy("order", "asc"));
onSnapshot(outingsQ, (snap) => {
  outings = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderPatrolLog();
  if (isAdmin) populateOutingSelect();
});

function renderPatrolLog() {
  patrolLogBody.innerHTML = "";
  if (!currentPatrolId) return;

  // Chuck Box Check In rows: only the ones logged FOR this patrol.
  const checkinRows = outings.filter(o => o.isChuckboxCheckin && o.chuckboxCheckinFor === currentPatrolId);

  // Regular outings: visible publicly only if this patrol has a leader logged.
  const realOutings = isAdmin
    ? outings.filter(o => !o.isChuckboxCheckin)
    : outings.filter(o => !o.isChuckboxCheckin && o.leaders?.[currentPatrolId]?.trim());

  const combined = [
    ...checkinRows.map(o => ({ ...o, _kind: "checkin" })),
    ...realOutings.map(o => ({ ...o, _kind: "outing" }))
  ].sort((a, b) => (b.order ?? 0) - (a.order ?? 0));

  if (combined.length === 0) {
    patrolLogBody.innerHTML = `<tr><td colspan="${isAdmin ? 3 : 2}" class="patrol-log-empty">No outings logged yet.</td></tr>`;
    return;
  }

  combined.forEach(o => {
    const tr = document.createElement("tr");
    if (o._kind === "checkin") {
      const dateStr = formatDateShort(o.date);
      tr.innerHTML = `
        <td><em>Chuck Box Check In (${dateStr})</em></td>
        <td>—</td>
        ${isAdmin ? `<td><button class="btn-del-row" data-id="${o.id}" title="Remove">✕</button></td>` : ""}
      `;
    } else {
      const leaderName = o.leaders?.[currentPatrolId] || "";
      tr.innerHTML = `
        <td>${escHtml(o.outing)}</td>
        <td>${escHtml(leaderName)}</td>
        ${isAdmin ? `<td><button class="btn-del-row" data-id="${o.id}" title="Remove">✕</button></td>` : ""}
      `;
    }
    patrolLogBody.appendChild(tr);
  });

  if (isAdmin) {
    patrolLogBody.querySelectorAll(".btn-del-row").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Remove this entry? This affects all chuckboxes that share it.")) return;
        await deleteDoc(doc(db, "troops", TROOP_ID, "outings", btn.dataset.id));
      });
    });
  }
}
