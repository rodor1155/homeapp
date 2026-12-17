"use client";

import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Card } from "@/components/ui";
import type { EmergencyPlan } from "@/lib/emergency-plan";
import { buildBackup, validateImport } from "@/lib/emergency-backup";

function downloadText(text: string, filename: string): boolean {
  try {
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export default function BackupPanel({
  plan,
  onImport,
  onMessage,
}: {
  plan: EmergencyPlan;
  onImport: (next: EmergencyPlan) => void;
  onMessage: (message: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<EmergencyPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleExport() {
    const today = new Date().toISOString().slice(0, 10);
    const ok = downloadText(
      buildBackup(plan),
      `hearth-emergency-plan-backup-${today}.json`,
    );
    onMessage(
      ok
        ? "Backup saved to this device."
        : "Sorry — this device would not let us save the file.",
    );
  }

  function handleFile(file: File | undefined) {
    setError(null);
    setPending(null);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = validateImport(reader.result as string);
      if (result.ok) {
        setPending(result.plan);
      } else {
        setError(result.reason);
      }
    };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsText(file);
  }

  function confirmImport() {
    if (pending) {
      onImport(pending);
      setPending(null);
      onMessage("Plan restored from backup.");
    }
  }

  return (
    <Card title="Backup & restore">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-soft">
          Save a full copy of your plan, including your supplies, food plan and
          outage settings. Restoring replaces the plan on this device.
        </p>

        <button type="button" onClick={handleExport} className="btn w-full">
          <Download size={17} aria-hidden />
          Save backup
        </button>

        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="btn-quiet w-full"
        >
          <Upload size={17} aria-hidden />
          Restore from backup
        </button>

        {error ? (
          <p className="rounded-lg bg-oxblood-tint px-3 py-2 text-sm text-oxblood" role="status">
            {error}
          </p>
        ) : null}

        {pending ? (
          <div className="rounded-lg bg-ochre-tint p-3 text-sm text-ochre" role="alertdialog">
            <p className="font-medium">
              Replace your current plan with this backup?
            </p>
            <p className="mt-1 text-ink-soft">
              {pending.householdSize}{" "}
              {pending.householdSize === 1 ? "person" : "people"} ·{" "}
              {pending.preparedness.inventory.length} supply items ·{" "}
              {pending.foodPlanner.days.filter((d) =>
                Object.values(d).some((slot) => slot.name),
              ).length}{" "}
              planned days.
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={confirmImport} className="btn flex-1">
                Replace
              </button>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="btn-quiet flex-1"
              >
                Keep mine
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
