// ══════════════════════════════════════════════════════════════════════
// CREATE TROOP SCRIPT
// Run this from your terminal to seed a new troop in Firestore.
// Usage: node createTroop.js
// Requires: npm install firebase-admin
// Also requires: GOOGLE_APPLICATION_CREDENTIALS env var pointing to your
//   Firebase service account JSON key (download from Firebase console →
//   Project Settings → Service accounts → Generate new private key).
// ══════════════════════════════════════════════════════════════════════

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

// ── EDIT THESE FOR EACH NEW TROOP ──────────────────────────────────────
const TROOP_ID        = "1";           // becomes the URL path segment
const TROOP_NAME      = "Test Troop";
const BASIC_PASSWORD  = "PPindahouse";     // check-in / check-out gate
const ADMIN_PASSWORD  = "PPindahouse"; // admin panel gate
const TROOP_LOCATION  = "Darnestown, Maryland";
// ───────────────────────────────────────────────────────────────────────

if (!getApps().length) {
  initializeApp();
}
const db = getFirestore();

async function createTroop() {
  const troopRef = db.collection("troops").doc(TROOP_ID);
  const existing = await troopRef.get();

  if (existing.exists) {
    console.error(`❌ Troop "${TROOP_ID}" already exists. Edit TROOP_ID and try again.`);
    process.exit(1);
  }

  await troopRef.set({
    name: TROOP_NAME,
    location: TROOP_LOCATION,
    headerColor: "#2D5016",
    basicPassword: BASIC_PASSWORD,
    adminPassword: ADMIN_PASSWORD,
    lateDays: 8,
    missingDaysOffset: 6,
    equipmentTypes: ["Tent", "Cooler", "Dry Bin", "Rain Fly", "Water Jug", "Other"],
    emailSettings: {
      checkinEmailEnabled: false,
      weeklyEmailEnabled: false,
      weeklyDay: "Sunday",
      recipients: []
    }
  });
  console.log(`✓ Troop doc created: troops/${TROOP_ID}`);

  // Seed the undeletable "Other" category
  await troopRef.collection("categories").doc("other").set({ name: "Other", order: 999999999999999999999999999999999999999999999 });
  console.log("✓ Default 'Other' category seeded");

  // ── SEED YOUR TROOP'S PATROLS ──────────────────────────────────────
  // Edit or add rows as needed. IDs can be anything URL-safe (lowercase).
  const patrols = [
    { id: "cobra",    name: "🐍 Cobra",       order: 0 },
    { id: "egg",      name: "🥚 Egg",          order: 1 },
    { id: "moose",    name: "🫎 Moose",         order: 2 },
    { id: "scorpion", name: "🦂 Scorpion",      order: 3 },
    { id: "adult",    name: "🧑‍🍳 Adult",      order: 4 },
  ];
  for (const p of patrols) {
    await troopRef.collection("patrols").doc(p.id).set({ name: p.name, order: p.order });
    console.log(`  ✓ Patrol: ${p.name}`);
  }

  // ── SEED CATEGORIES ────────────────────────────────────────────────
  const categories = [
    { id: "consumable", name: "Consumables", order: 0 },
    { id: "utensil",    name: "Utensils",    order: 1 },
    { id: "cooking",    name: "Cooking",     order: 2 },
    // "other" already seeded above (order: 9999 keeps it last)
  ];
  for (const c of categories) {
    await troopRef.collection("categories").doc(c.id).set({ name: c.name, order: c.order });
    console.log(`  ✓ Category: ${c.name}`);
  }

  // ── SEED ITEMS ─────────────────────────────────────────────────────
  // isConsumable controls the status cycle (checked/low/empty vs checked/damaged/missing)
  // exclusivePatrolIds: [] means shows for all patrols
  const items = [
    // Consumables
    { name: "Liquid Soap",       emoji: "🧴", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Sponge",            emoji: "🧽", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Steel Wool",        emoji: "✨", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Sanitization Tabs", emoji: "💊", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Paper Towels",      emoji: "🧻", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Aluminum Foil",     emoji: "🥡", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Cooking Spray",     emoji: "🧴", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Vegetable Oil",     emoji: "🫗", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Salt",              emoji: "🧂", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Pepper",            emoji: "🧂", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Old Bay Seasoning", emoji: "🌿", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    { name: "Cinnamon",          emoji: "🟤", isConsumable: true,  categoryId: "consumable", quantity: 1 },
    // Utensils
    { name: "Vegetable Peeler",  emoji: "🔪", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Knife",             emoji: "🗡️", isConsumable: false, categoryId: "utensil",    quantity: 2 },
    { name: "Tongs",             emoji: "🥢", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Large Spoon",       emoji: "🥄", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Slotted Spoon",     emoji: "🥄", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Ladle",             emoji: "🥣", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Can Opener",        emoji: "🔧", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    { name: "Spatula",           emoji: "🍳", isConsumable: false, categoryId: "utensil",    quantity: 1 },
    // Cooking
    { name: "Camp Stove",        emoji: "🔥", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Pan Handle",        emoji: "🔩", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Cutting Board",     emoji: "🔪", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Big Pot",           emoji: "🍲", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Big Pot Lid",       emoji: "⭕", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Medium Pot",        emoji: "🍲", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Medium Pot Lid",    emoji: "⭕", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Small Pot",         emoji: "🍲", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Small Pot Lid",     emoji: "⭕", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Pan",               emoji: "🍳", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Cast Iron Griddle", emoji: "🔲", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Colander",          emoji: "🫧", isConsumable: false, categoryId: "cooking",    quantity: 1 },
    { name: "Plates",            emoji: "🍽️", isConsumable: false, categoryId: "cooking",    quantity: 5 },
    // Other
    { name: "Propane Hose",      emoji: "🔗", isConsumable: false, categoryId: "other",      quantity: 1 },
    { name: "Measuring Cup",     emoji: "📏", isConsumable: false, categoryId: "other",      quantity: 1 },
    { name: "Hot Glove",         emoji: "🧤", isConsumable: false, categoryId: "other",      quantity: 2 },
    { name: "Picnic Table Cover",emoji: "🛋️", isConsumable: false, categoryId: "other",      quantity: 1 },
    { name: "Fire Blanket",      emoji: "🔴", isConsumable: false, categoryId: "other",      quantity: 1 },
  ];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    await troopRef.collection("chuckboxItems").add({
      ...it,
      exclusivePatrolIds: [],
      order: i
    });
    console.log(`  ✓ Item: ${it.name}`);
  }

  console.log(`\n🎉 Troop ${TROOP_ID} is ready. Visit: https://troop-equipment.web.app/${TROOP_ID}/`);
}

createTroop().catch(err => { console.error(err); process.exit(1); });
