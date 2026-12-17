"use client";

import { Check, Thermometer } from "lucide-react";
import { Card, Field } from "@/components/ui";
import {
  WARM_ROOM_CHECKLIST_ITEMS,
  type EmergencyPlan,
  type WarmRoomChecklistId,
} from "@/lib/emergency-plan";

/**
 * The warm-room planner — a single room, chosen and checked now, so the
 * household knows exactly where to gather and how to stay warm when the heating
 * goes off. Deliberately conservative: one room only, layered clothing,
 * blankets, closing curtains and unused rooms, and never an outdoor stove,
 * barbecue, heater or generator indoors.
 */
export default function WarmRoomPlanner({
  plan,
  update,
}: {
  plan: EmergencyPlan;
  update: (mutator: (prev: EmergencyPlan) => EmergencyPlan) => void;
}) {
  const warmRoom = plan.warmRoom;

  function patch(patch: Partial<EmergencyPlan["warmRoom"]>) {
    update((prev) => ({
      ...prev,
      warmRoom: { ...prev.warmRoom, ...patch },
    }));
  }

  function toggle(id: WarmRoomChecklistId) {
    update((prev) => ({
      ...prev,
      warmRoom: {
        ...prev.warmRoom,
        checklist: {
          ...prev.warmRoom.checklist,
          [id]: !prev.warmRoom.checklist[id],
        },
      },
    }));
  }

  return (
    <Card
      title="Warm room"
      action={
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-ochre-tint text-ochre"
        >
          <Thermometer size={18} strokeWidth={1.9} />
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">
          If the heating goes off, gather in one room and keep the warmth in.
          Pick the room now and work through the steps so it&rsquo;s ready.
        </p>

        <Field label="Your one warm room" hint="choose a single room">
          <input
            className="field-input"
            value={warmRoom.room}
            maxLength={120}
            placeholder="e.g. the living room"
            onChange={(e) => patch({ room: e.target.value })}
          />
        </Field>

        <Field label="Reviewed on" hint="check it again every so often">
          <input
            className="field-input tnum"
            type="date"
            value={warmRoom.reviewDate}
            onChange={(e) => patch({ reviewDate: e.target.value })}
          />
        </Field>

        <ul className="flex flex-col">
          {WARM_ROOM_CHECKLIST_ITEMS.map((item) => {
            const ticked = warmRoom.checklist[item.id] === true;
            return (
              <li key={item.id}>
                <label
                  className={`flex cursor-pointer items-start gap-3 px-1 py-2.5 ${
                    ticked ? "opacity-80" : ""
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                      ticked
                        ? "border-sage-soft bg-sage-tint text-sage"
                        : "border-rule-strong bg-paper-raised text-transparent"
                    }`}
                  >
                    <Check size={15} strokeWidth={3} aria-hidden />
                  </span>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={ticked}
                    onChange={() => toggle(item.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-sm font-medium ${
                        ticked ? "text-ink-faint line-through" : "text-ink"
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="block text-xs text-ink-faint">
                      {item.hint}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        <p
          className="rounded-lg bg-oxblood-tint px-3 py-2 text-sm text-oxblood"
          role="note"
        >
          Never use an outdoor stove, barbecue, heater or generator indoors —
          they give off deadly carbon monoxide. Use them outside only.
        </p>
      </div>
    </Card>
  );
}
