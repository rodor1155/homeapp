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
  drinkingWaterShortfallLitres,
  drinkingWaterTargetLitres,
  foodShortfallPortions,
  foodTargetPortions,
  formatDays,
  drinkingWaterDaysCovered,
  type EmergencyPlan,
  type FamilyPlan,
} from "@/lib/emergency-plan";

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
