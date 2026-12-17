/*
 * Hearth — emergency plan export.
 *
 * Builds the self-contained, dependency-free HTML document the family plan is
 * saved as ("save offline") and printed from ("print / save as PDF"). The
 * string contains its own inline styles and no <script>, no <link>, no images —
 * it renders identically opened from disk, email or a messaging app, with no
 * site, JavaScript, login or network connection involved.
 *
 * Also owns the "Power cut now" action copy, kept as data so the on-screen
 * high-contrast view and the printed sheet never drift apart.
 */

import {
  CHECKLIST_ITEMS,
  WARM_ROOM_CHECKLIST_ITEMS,
  drinkingWaterShortfallLitres,
  drinkingWaterTargetLitres,
  foodShortfallPortions,
  foodTargetPortions,
  formatDays,
  drinkingWaterDaysCovered,
  type EmergencyPlan,
  type FamilyPlan,
} from "@/lib/emergency-plan";
import {
  LIMITING_ACTIONS,
  RESOURCE_LABELS,
  batteryCalculations,
  formatHours,
  simulateOutage,
} from "@/lib/emergency-outage";
import {
  OPTIONAL_GROUP_LABELS,
  shoppingList,
} from "@/lib/emergency-inventory";
import {
  PLANNER_DAYS,
  MEAL_SLOT_LABELS,
  plannerTotals,
  foodBuyingList,
} from "@/lib/emergency-food";
import { fuelBreakdown, fuelTotalWhPerDay } from "@/lib/emergency-fuel";
import {
  OFWAT_CONTACT_URL,
  WATER_PROVIDERS_BY_NATION,
  WATER_SUPPLIER_FINDER_URL,
} from "@/lib/emergency-contacts";
import {
  ENERGY_EMERGENCY_CONTACTS,
  POWER_CUT_GUIDANCE_URL,
  telDigits,
} from "@/lib/emergency-heat";

export type LocaleLabel = "UK" | "US";

export type PowerCutStage = {
  key: "hour" | "day" | "threeDays";
  title: string;
  subtitle: string;
  items: string[];
};

/**
 * The first-hour / first-day / three-day actions, grounded in the "Be Ready"
 * and London Fire Brigade guidance. The power-cut report number (105) is only
 * shown for UK households; elsewhere the copy points at the network operator
 * rather than a hard-coded number.
 */
export function powerCutStages(locale: LocaleLabel = "UK"): PowerCutStage[] {
  const reportOutage =
    locale === "UK"
      ? "If a neighbour's power is off too, report it to your network operator on 105."
      : "If a neighbour's power is off too, report it to your network operator.";

  return [
    {
      key: "hour",
      title: "First hour",
      subtitle: "Stay safe and check it's real.",
      items: [
        "Check your trip switch first — the fault may be in your home.",
        reportOutage,
        "Use a torch, not candles.",
        "Keep the fridge and freezer closed to hold the cold in.",
        "Check on anyone nearby who might need a hand.",
      ],
    },
    {
      key: "day",
      title: "First day",
      subtitle: "Stay warm, fed and informed.",
      items: [
        "Listen for updates on a battery or wind-up radio.",
        "Keep your phone charged from the power bank.",
        "Eat food that needs no cooking or heating.",
        "If you must cook, use a camping stove or barbecue outside only — never indoors.",
      ],
    },
    {
      key: "threeDays",
      title: "Three days",
      subtitle: "Settle in and keep each other going.",
      items: [
        "Wrap up in layers and blankets — do not improvise heaters or burn anything for warmth.",
        "Drink the drinking water first; keep the extra water for cooking and washing.",
        "Stay in touch with neighbours, family and anyone living alone.",
        "Follow the advice of the emergency services and your network operator.",
      ],
    },
  ];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Escaped, print-safe HTML for the richer v2 sections (outage, prepare, food,
 *  fuel, water providers). Kept dependency-free so the saved file still works
 *  fully offline. */
function buildHubSections(
  plan: EmergencyPlan,
  includeSensitiveNotes: boolean,
): string {
  const sections: string[] = [];

  // --- Outage simulator summary -------------------------------------------
  const outage = simulateOutage({
    householdSize: plan.householdSize,
    durationHours: plan.outage.durationHours,
    failing: plan.outage.failing,
    drinkingWaterLitres: plan.drinkingWaterLitres,
    foodPortions: plan.foodPortions,
    battery: {
      phoneMah: plan.outage.phoneMah,
      bankMah: plan.outage.bankMah,
      bankEfficiencyPercent: plan.outage.bankEfficiencyPercent,
      phoneDailyUsagePercent: plan.outage.phoneDailyUsagePercent,
    },
  });
  const failingRows = outage.failing
    .map((id) => {
      const resource = outage.resources.find((r) => r.id === id);
      if (!resource) return "";
      const stored =
        resource.unknown ? "not checked" : `${resource.stored} ${resource.unit}`;
      const covered = resource.unknown
        ? "unknown"
        : resource.shortfall === 0
          ? "covered"
          : `short by ${resource.shortfall} ${resource.unit}`;
      return `<li>${escapeHtml(RESOURCE_LABELS[id])} — ${escapeHtml(stored)} (${escapeHtml(
        covered,
      )})</li>`;
    })
    .join("");
  const limitingLine = outage.limiting
    ? `<p class="shortfall">First to run out: <strong>${escapeHtml(
        RESOURCE_LABELS[outage.limiting],
      )}</strong>. ${LIMITING_ACTIONS[outage.limiting]
        .map((a) => escapeHtml(a))
        .join(" ")}</p>`
    : "";
  sections.push(
    `<h2>Outage simulator</h2>
      <p class="meta">Planning for a ${outage.durationHours}-hour outage, ${
        plan.householdSize
      } ${plan.householdSize === 1 ? "person" : "people"}.</p>
      <ul>${failingRows}</ul>
      ${limitingLine}`,
  );

  // --- Battery calculator ------------------------------------------------
  const battery = batteryCalculations({
    phoneMah: plan.outage.phoneMah,
    bankMah: plan.outage.bankMah,
    bankEfficiencyPercent: plan.outage.bankEfficiencyPercent,
    phoneDailyUsagePercent: plan.outage.phoneDailyUsagePercent,
  });
  if (battery.fullCharges != null) {
    sections.push(
      `<h2>Phone &amp; battery</h2>
        <div class="stat"><span>Power bank charges the phone</span><strong>${Math.round(
          battery.fullCharges * 10,
        ) / 10} times</strong></div>
        <div class="stat"><span>Phone stays alive</span><strong>${formatHours(
          battery.phoneAliveHours,
        )}</strong></div>`,
    );
  }

  // --- Preparedness inventory + shopping list ----------------------------
  const prep = plan.preparedness;
  const inventoryRows = prep.inventory
    .filter((item) => {
      if (item.optional === "baby") return prep.hasBaby;
      if (item.optional === "pets") return prep.hasPets;
      return true;
    })
    .map((item) => {
      const qty = item.quantity == null ? "not checked" : `${item.quantity} ${item.unit}`;
      const group = item.optional ? ` (${OPTIONAL_GROUP_LABELS[item.optional]})` : "";
      return `<li>${escapeHtml(item.name)} — ${escapeHtml(qty)}${escapeHtml(group)}</li>`;
    })
    .join("");
  const shoppingEntries = shoppingList(prep, plan.householdSize)
    .filter((entry) => entry.gap == null || entry.gap > 0)
    .map((entry) => {
      if (entry.gap == null) return `<li>Check ${escapeHtml(entry.name)} (aim for ${entry.target})</li>`;
      return `<li>Buy ${entry.gap} ${escapeHtml(entry.unit)} of ${escapeHtml(entry.name)}</li>`;
    })
    .join("");
  sections.push(
    `<h2>Stored supplies</h2>
      ${inventoryRows ? `<ul>${inventoryRows}</ul>` : `<p class="meta">No items yet.</p>`}
      ${
        shoppingEntries
          ? `<h3>Shopping list</h3><ul>${shoppingEntries}</ul>`
          : ""
      }`,
  );

  // --- Medicines (names only, never doses) ------------------------------
  const medicineRows = prep.medicines
    .map((med) => {
      const amount = med.amount == null ? "not checked" : `${med.amount} ${med.unit}`;
      const kind = med.kind === "prescription" ? "prescription" : "over the counter";
      const note = includeSensitiveNotes && med.note ? ` — ${med.note}` : "";
      return `<li>${escapeHtml(med.name)} (${escapeHtml(kind)}) — ${escapeHtml(amount)}${escapeHtml(
        note,
      )}</li>`;
    })
    .join("");
  if (medicineRows) {
    sections.push(
      `<h2>Medicines</h2>
        <p class="meta">Names and amounts only — doses are never stored here.</p>
        <ul>${medicineRows}</ul>`,
    );
  }

  // --- Documents + contacts ---------------------------------------------
  const documentRows = prep.documents
    .map((doc) => {
      const where = doc.location ? ` — kept ${doc.location}` : "";
      const copy = doc.haveCopy ? " (copy to hand)" : "";
      return `<li>${escapeHtml(doc.name)}${escapeHtml(where)}${copy}</li>`;
    })
    .join("");
  const contactRows = prep.contacts
    .map((contact) => {
      const parts = [
        contact.name,
        contact.role,
        contact.phone,
        ...(includeSensitiveNotes ? [contact.note] : []),
      ]
        .filter(Boolean)
        .join(" — ");
      return `<li>${escapeHtml(parts)}</li>`;
    })
    .join("");
  if (documentRows || contactRows) {
    sections.push(
      `<h2>Documents &amp; contacts</h2>
        ${documentRows ? `<h3>Documents</h3><ul>${documentRows}</ul>` : ""}
        ${contactRows ? `<h3>Contacts</h3><ul>${contactRows}</ul>` : ""}`,
    );
  }

  // --- Food planner -------------------------------------------------------
  const totals = plannerTotals(plan.foodPlanner);
  const foodRows = plan.foodPlanner.days
    .map((day, index) => {
      const meals = Object.entries(day)
        .filter(([, slot]) => slot.name)
        .map(([key, slot]) => {
          const label = MEAL_SLOT_LABELS[key as keyof typeof MEAL_SLOT_LABELS];
          const energy = slot.kcal > 0 ? `${slot.kcal} kcal` : "kcal unknown";
          return `${label}: ${slot.name} (${slot.portions} portions, ${energy})`;
        })
        .join("; ");
      return meals ? `<li><strong>${escapeHtml(PLANNER_DAYS[index])}</strong> — ${escapeHtml(
        meals,
      )}</li>` : "";
    })
    .join("");
  if (foodRows) {
    sections.push(
      `<h2>Food plan (7 days)</h2>
        <p class="meta">${totals.portions} portions · ${totals.kcal} kcal · ${totals.proteinG} g protein.</p>
        <ul>${foodRows}</ul>`,
    );
  }
  const buying = foodBuyingList(plan.foodPlanner);
  if (buying.length > 0) {
    sections.push(
      `<h2>Food buying list</h2>
        <ul>${buying
          .map((b) => `<li>${b.portions} portions — ${escapeHtml(b.dish)}</li>`)
          .join("")}</ul>`,
    );
  }

  // --- Fuel --------------------------------------------------------------
  const fuelTotal = fuelTotalWhPerDay(plan.fuel);
  const fuelRows = fuelBreakdown(plan.fuel)
    .map((appliance) => {
      const draw =
        appliance.whPerDay == null
          ? "unknown"
          : `${Math.round(appliance.whPerDay)} Wh/day`;
      return `<li>${escapeHtml(appliance.name)} — ${escapeHtml(draw)}</li>`;
    })
    .join("");
  if (fuelRows || fuelTotal != null) {
    sections.push(
      `<h2>Fuel &amp; energy</h2>
        ${fuelTotal != null ? `<p class="meta">About ${Math.round(fuelTotal)} Wh per day.</p>` : ""}
        ${fuelRows ? `<ul>${fuelRows}</ul>` : ""}
        <p class="note">Never run a generator, camping stove or barbecue indoors.</p>`,
    );
  }

  // --- Review notes (hygiene / heat / water) ----------------------------
  const reviewNotes = [
    { label: "Hygiene plan", value: prep.hygienePlan },
    { label: "Staying warm", value: prep.heatPlan },
    { label: "Water plan", value: prep.waterPlan },
  ].filter((note) => note.value !== "");
  if (reviewNotes.length > 0) {
    sections.push(
      `<h2>Review notes</h2>
        ${reviewNotes
          .map(
            (note) =>
              `<p><strong>${escapeHtml(note.label)}:</strong> ${escapeHtml(
                note.value,
              )}</p>`,
          )
          .join("")}`,
    );
  }

  // --- Water providers ---------------------------------------------------
  const waterRows = WATER_PROVIDERS_BY_NATION.map((nation) => {
    const providers = nation.providers
      .map((p) => {
        const phone = p.phone
          ? ` — ${escapeHtml(p.phone)}${
              p.phoneLabel ? ` (${escapeHtml(p.phoneLabel)})` : ""
            }`
          : "";
        return `<li>${escapeHtml(p.name)}${phone} — ${escapeHtml(p.website)}</li>`;
      })
      .join("");
    return `<h3>${escapeHtml(nation.label)}</h3><ul>${providers}</ul>`;
  }).join("");
  sections.push(
    `<h2>Water providers</h2>
      <p class="meta">Your supply and sewerage companies can be different — confirm yours with the official finder before calling.</p>
      ${waterRows}
      <p class="note">Find your supplier: ${escapeHtml(
        WATER_SUPPLIER_FINDER_URL,
      )} · Ofwat water company contacts: ${escapeHtml(OFWAT_CONTACT_URL)}</p>`,
  );

  // --- Warm room ---------------------------------------------------------
  const warmRoom = plan.warmRoom;
  const warmRoomRows = WARM_ROOM_CHECKLIST_ITEMS.map((item) => {
    const ticked = warmRoom.checklist[item.id] === true;
    return `<li class="${ticked ? "done" : ""}"><span class="box">${
      ticked ? "&#10003;" : ""
    }</span> ${escapeHtml(item.label)}</li>`;
  }).join("");
  const warmRoomHeading = warmRoom.room
    ? `<p class="meta">Chosen room: <strong>${escapeHtml(warmRoom.room)}</strong>${
        warmRoom.reviewDate ? ` · reviewed ${escapeHtml(warmRoom.reviewDate)}` : ""
      }</p>`
    : `<p class="meta">No room chosen yet.</p>`;
  sections.push(
    `<h2>Warm room</h2>
      ${warmRoomHeading}
      <ul class="checklist">${warmRoomRows}</ul>
      <p class="shortfall"><strong>Safety:</strong> never run an outdoor stove, barbecue, heater or generator indoors — they give off deadly carbon monoxide. Use them outside only.</p>`,
  );

  return sections.join("\n");
}

const FAMILY_PLAN_LINES: { key: keyof FamilyPlan; label: string }[] = [
  { key: "meetingPlace", label: "Meeting place (if you can't get home)" },
  { key: "backupMeetingPlace", label: "Backup meeting place" },
  { key: "trustedContact", label: "Trusted contact" },
  { key: "schoolPickup", label: "School / childcare pickup" },
  { key: "kitLocation", label: "Emergency kit kept at" },
];

export type FamilyPlanHtmlOptions = {
  locale: LocaleLabel;
  householdName: string;
  generatedAt: string;
  appName?: string;
  /**
   * Include private medicine and contact notes in the exported/printed plan.
   * Defaults to false so those notes are left out unless the user opts in.
   */
  includeSensitiveNotes?: boolean;
};

/**
 * A complete standalone HTML document for the family plan. No external
 * references of any kind, so it survives being saved, shared and opened offline.
 */
export function buildFamilyPlanHtml(
  plan: EmergencyPlan,
  options: FamilyPlanHtmlOptions,
): string {
  const appName = options.appName ?? "Hearth";
  const emergencyNumber =
    options.locale === "UK"
      ? "call 999"
      : "call your local emergency number";
  const targetDrinking = drinkingWaterTargetLitres(plan.householdSize, plan.durationDays);
  const targetFood = foodTargetPortions(plan.householdSize, plan.durationDays);
  const shortDrinking = drinkingWaterShortfallLitres(
    plan.householdSize,
    plan.durationDays,
    plan.drinkingWaterLitres,
  );
  const shortFood = foodShortfallPortions(
    plan.householdSize,
    plan.durationDays,
    plan.foodPortions,
  );

  const checklistRows = CHECKLIST_ITEMS.map((item) => {
    const ticked = plan.checklist[item.id] === true;
    return `<li class="${ticked ? "done" : ""}"><span class="box">${
      ticked ? "&#10003;" : ""
    }</span> ${escapeHtml(item.label)}</li>`;
  }).join("\n");

  const writeInLines = FAMILY_PLAN_LINES.map((line) => {
    const value = plan.familyPlan[line.key];
    return `<div class="writein"><span class="writein-label">${escapeHtml(
      line.label,
    )}</span><span class="writein-rule">${
      value ? escapeHtml(value) : "&nbsp;"
    }</span></div>`;
  }).join("\n");

  const stages = powerCutStages(options.locale)
    .map(
      (stage) => `<section class="stage"><h3>${escapeHtml(stage.title)}</h3>
        <ul>${stage.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul></section>`,
    )
    .join("\n");

  const hubSections = buildHubSections(plan, options.includeSensitiveNotes === true);

  // Verified GB vs NI energy emergency numbers, shown to dial (tel: links work
  // offline). Source URLs are printed as plain text for reference. GB-only:
  // the 105 national power-cut number and the GB/NI gas numbers do not apply
  // outside the UK.
  const energyRows = ENERGY_EMERGENCY_CONTACTS.map((contact) => {
    return `<li><strong>${escapeHtml(contact.label)}</strong> — <a class="tel" href="tel:${escapeHtml(
      telDigits(contact.phone),
    )}">${escapeHtml(contact.phone)}</a><br><span class="meta">${escapeHtml(
      contact.source,
    )}</span></li>`;
  }).join("");
  const energySection =
    options.locale === "UK"
      ? `<h2>Emergency numbers</h2>
      <p class="meta">Verified 17 December 2026. Report a power cut or gas emergency — shown to dial, never called by the app.</p>
      <ul>${energyRows}</ul>
      <p class="note">Power-cut guidance: ${escapeHtml(POWER_CUT_GUIDANCE_URL)}</p>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(appName)} · Household emergency plan</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    color: #1f2a44; background: #ffffff;
    line-height: 1.5; font-size: 15px;
  }
  .page { max-width: 46rem; margin: 0 auto; padding: 1.5rem; }
  header { border-bottom: 2px solid #1f2a44; padding-bottom: .75rem; margin-bottom: 1rem; }
  h1 { font-size: 1.5rem; margin: 0 0 .15rem; }
  .meta { color: #5b6478; font-size: .875rem; margin: 0; }
  h2 { font-size: 1.05rem; margin: 1.4rem 0 .5rem; border-bottom: 1px solid #d8dce4; padding-bottom: .3rem; }
  h3 { font-size: .95rem; margin: 0 0 .25rem; }
  .stat { display: flex; justify-content: space-between; gap: 1rem; padding: .3rem 0; border-bottom: 1px dotted #d8dce4; }
  .stat strong { font-variant-numeric: tabular-nums; }
  .shortfall { color: #9a3f36; font-weight: 600; }
  ul { margin: .35rem 0 .35rem 1.2rem; padding: 0; }
  li { margin: .2rem 0; }
  .checklist { list-style: none; margin-left: 0; }
  .checklist li { display: flex; gap: .5rem; align-items: flex-start; }
  .box { flex: none; width: 1em; text-align: center; }
  .done .box { color: #3d5c42; font-weight: 700; }
  .writein { display: flex; flex-direction: column; gap: .1rem; margin: .6rem 0; }
  .writein-label { font-size: .75rem; color: #5b6478; }
  .writein-rule { border-bottom: 1px solid #1f2a44; min-height: 1.4rem; padding: 0 .2rem; }
  .stage { margin: .7rem 0; padding: .6rem .8rem; border-left: 3px solid #1f2a44; }
  a { color: #1f2a44; text-decoration: underline; }
  a.tel { font-size: 1.1rem; font-weight: 700; text-decoration: none; border-bottom: 1px solid #1f2a44; }
  .note { font-size: .75rem; color: #5b6478; margin-top: 1.2rem; }
  footer { margin-top: 1.5rem; padding-top: .6rem; border-top: 1px solid #d8dce4; font-size: .7rem; color: #5b6478; }
  @media print {
    body { font-size: 12px; }
    .page { padding: 0; }
    .writein-rule { border-bottom-color: #000; }
    header, footer { border-color: #000; }
  }
</style>
</head>
<body>
<div class="page">
  <header>
    <h1>Household emergency plan</h1>
    <p class="meta">${escapeHtml(options.householdName)} · Prepared in ${escapeHtml(
      appName,
    )} · ${escapeHtml(options.generatedAt)}</p>
  </header>

  <h2>At a glance</h2>
  <div class="stat"><span>People</span><strong>${plan.householdSize}</strong></div>
  <div class="stat"><span>Plan for</span><strong>${plan.durationDays} days</strong></div>

  <h2>Water</h2>
  <div class="stat"><span>Drinking water on hand</span><strong>${plan.drinkingWaterLitres} L</strong></div>
  <div class="stat"><span>Drinking water needed</span><strong>${targetDrinking} L</strong></div>
  <div class="stat"><span>Drinking water lasts</span><strong>${formatDays(
    drinkingWaterDaysCovered(plan.householdSize, plan.drinkingWaterLitres),
  )}</strong></div>
  ${
    shortDrinking > 0
      ? `<div class="stat shortfall"><span>Drinking water short by</span><strong>${shortDrinking} L</strong></div>`
      : `<div class="stat"><span>Drinking water</span><strong>Covered</strong></div>`
  }
  <div class="stat"><span>Extra water (cooking &amp; washing) on hand</span><strong>${plan.washingWaterLitres} L</strong></div>

  <h2>Ready-to-eat food</h2>
  <div class="stat"><span>Portions on hand</span><strong>${plan.foodPortions}</strong></div>
  <div class="stat"><span>Portions needed (3 per person per day)</span><strong>${targetFood}</strong></div>
  ${
    shortFood > 0
      ? `<div class="stat shortfall"><span>Food short by</span><strong>${shortFood} portions</strong></div>`
      : `<div class="stat"><span>Food</span><strong>Covered</strong></div>`
  }

  <h2>Checklist</h2>
  <ul class="checklist">${checklistRows}</ul>

  <h2>Write in your plan</h2>
  ${writeInLines}

  <h2>If the power goes out</h2>
  ${stages}

  ${hubSections}

  ${energySection}

  <p class="note">Water figures follow the government "Be Ready" guidance (3 litres of
  drinking water per person per day, plus extra for cooking and washing). Food is a rough
  guide of three portions per person per day. This sheet is for planning — it is not
  medical advice, and it does not replace the advice of the emergency services.</p>

  <footer>
    Prepared with ${escapeHtml(appName)}. Guidance: beready.campaign.gov.uk/be-ready-for-emergencies
    and london-fire.gov.uk/safety/the-home/be-ready. In an emergency, ${escapeHtml(
      emergencyNumber,
    )}.
  </footer>
</div>
</body>
</html>`;
}
