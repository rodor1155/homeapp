"use client";

import { useState } from "react";
import { CalendarPlus, Download, Plus, Trash2 } from "lucide-react";
import { Card, Field } from "@/components/ui";
import {
  INVENTORY_CATEGORIES,
  makeId,
  type ContactItem,
  type DocumentItem,
  type EmergencyPlan,
  type InventoryItem,
  type MedicineItem,
} from "@/lib/emergency-plan";
import {
  INVENTORY_CATEGORY_LABELS,
  shoppingList,
  shoppingListText,
  starterInventory,
} from "@/lib/emergency-inventory";
import { buildMaintenanceIcs } from "@/lib/emergency-reminders";

function downloadText(text: string, filename: string): boolean {
  try {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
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

function downloadIcs(text: string, filename: string): boolean {
  try {
    const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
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

function parseCount(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.min(parsed, 100_000);
}

export default function PreparePanel({
  plan,
  update,
}: {
  plan: EmergencyPlan;
  update: (mutator: (prev: EmergencyPlan) => EmergencyPlan) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [remindersSaved, setRemindersSaved] = useState(false);
  const prep = plan.preparedness;

  function patchPreparedness(patch: Partial<EmergencyPlan["preparedness"]>) {
    update((prev) => ({
      ...prev,
      preparedness: { ...prev.preparedness, ...patch },
    }));
  }

  function addInventoryItem() {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        inventory: [
          ...prev.preparedness.inventory,
          {
            id: makeId("item"),
            name: "",
            category: "food",
            quantity: null,
            perPerson: null,
            unit: "",
            reviewDate: "",
            optional: "",
          },
        ],
      },
    }));
  }

  function addStarterItems() {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        inventory: [...prev.preparedness.inventory, ...starterInventory()],
      },
    }));
  }

  function updateInventoryItem(id: string, patch: Partial<InventoryItem>) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        inventory: prev.preparedness.inventory.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      },
    }));
  }

  function removeInventoryItem(id: string) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        inventory: prev.preparedness.inventory.filter((item) => item.id !== id),
      },
    }));
  }

  function addMedicine() {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        medicines: [
          ...prev.preparedness.medicines,
          { id: makeId("med"), name: "", kind: "prescription", amount: null, unit: "", note: "" },
        ],
      },
    }));
  }

  function updateMedicine(id: string, patch: Partial<MedicineItem>) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        medicines: prev.preparedness.medicines.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      },
    }));
  }

  function removeMedicine(id: string) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        medicines: prev.preparedness.medicines.filter((m) => m.id !== id),
      },
    }));
  }

  function addDocument() {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        documents: [
          ...prev.preparedness.documents,
          { id: makeId("doc"), name: "", location: "", haveCopy: false },
        ],
      },
    }));
  }

  function updateDocument(id: string, patch: Partial<DocumentItem>) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        documents: prev.preparedness.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      },
    }));
  }

  function removeDocument(id: string) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        documents: prev.preparedness.documents.filter((d) => d.id !== id),
      },
    }));
  }

  function addContact() {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        contacts: [
          ...prev.preparedness.contacts,
          { id: makeId("contact"), name: "", role: "", phone: "", note: "" },
        ],
      },
    }));
  }

  function updateContact(id: string, patch: Partial<ContactItem>) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        contacts: prev.preparedness.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      },
    }));
  }

  function removeContact(id: string) {
    update((prev) => ({
      ...prev,
      preparedness: {
        ...prev.preparedness,
        contacts: prev.preparedness.contacts.filter((c) => c.id !== id),
      },
    }));
  }

  const entries = shoppingList(prep, plan.householdSize);
  const listText = shoppingListText(entries);

  function handleCopyList() {
    navigator.clipboard?.writeText(listText).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      },
      () => {},
    );
  }

  function handleDownloadList() {
    downloadText(listText, "hearth-shopping-list.txt");
  }

  function handleDownloadReminders() {
    const ok = downloadIcs(
      buildMaintenanceIcs(plan),
      "hearth-emergency-reminders.ics",
    );
    if (ok) {
      setRemindersSaved(true);
      window.setTimeout(() => setRemindersSaved(false), 3000);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="Your household">
        <p className="mb-3 text-sm text-ink-soft">
          Include a baby or pets so their supplies are added to your lists.
        </p>
        <div className="flex gap-2" role="group" aria-label="Extra household members">
          <button
            type="button"
            aria-pressed={prep.hasBaby}
            onClick={() => patchPreparedness({ hasBaby: !prep.hasBaby })}
            className={prep.hasBaby ? "btn" : "btn-quiet"}
          >
            We have a baby
          </button>
          <button
            type="button"
            aria-pressed={prep.hasPets}
            onClick={() => patchPreparedness({ hasPets: !prep.hasPets })}
            className={prep.hasPets ? "btn" : "btn-quiet"}
          >
            We have pets
          </button>
        </div>
      </Card>

      <Card title="Stored supplies">
        {prep.inventory.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">Nothing stored yet</p>
            <p className="empty-state-body">
              List what you keep at home — water, food, torches and more. We&rsquo;ll
              work out what to buy for {plan.householdSize}{" "}
              {plan.householdSize === 1 ? "person" : "people"}.
            </p>
            <button type="button" onClick={addStarterItems} className="btn mt-2">
              Add starter items
            </button>
            <button type="button" onClick={addInventoryItem} className="btn-quiet">
              <Plus size={16} aria-hidden />
              Add my own item
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {prep.inventory.map((item) => (
              <div key={item.id} className="rounded-lg border border-rule p-3">
                <div className="flex gap-2">
                  <input
                    className="field-input flex-1"
                    aria-label="Item name"
                    placeholder="Item name"
                    value={item.name}
                    maxLength={120}
                    onChange={(e) => updateInventoryItem(item.id, { name: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn-ghost h-11 w-11 shrink-0 p-0"
                    aria-label={`Remove ${item.name || "item"}`}
                    onClick={() => removeInventoryItem(item.id)}
                  >
                    <Trash2 size={17} aria-hidden />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label="Category">
                    <select
                      className="field-input"
                      value={item.category}
                      aria-label="Category"
                      onChange={(e) =>
                        updateInventoryItem(item.id, {
                          category: e.target.value as InventoryItem["category"],
                        })
                      }
                    >
                      {INVENTORY_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {INVENTORY_CATEGORY_LABELS[category]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Who it's for">
                    <select
                      className="field-input"
                      value={item.optional}
                      aria-label="Who it's for"
                      onChange={(e) =>
                        updateInventoryItem(item.id, {
                          optional: e.target.value as InventoryItem["optional"],
                        })
                      }
                    >
                      <option value="">Everyone</option>
                      <option value="baby">Baby</option>
                      <option value="pets">Pets</option>
                    </select>
                  </Field>
                  <Field label="On hand" hint="blank = not checked">
                    <input
                      className="field-input tnum"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="?"
                      value={item.quantity ?? ""}
                      onChange={(e) =>
                        updateInventoryItem(item.id, { quantity: parseCount(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label="Per person" hint="blank = not scaled">
                    <input
                      className="field-input tnum"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="—"
                      value={item.perPerson ?? ""}
                      onChange={(e) =>
                        updateInventoryItem(item.id, {
                          perPerson: parseCount(e.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field label="Unit">
                    <input
                      className="field-input"
                      placeholder="e.g. litres"
                      value={item.unit}
                      maxLength={24}
                      onChange={(e) => updateInventoryItem(item.id, { unit: e.target.value })}
                    />
                  </Field>
                  <Field label="Review / expiry">
                    <input
                      className="field-input tnum"
                      type="date"
                      value={item.reviewDate}
                      onChange={(e) =>
                        updateInventoryItem(item.id, { reviewDate: e.target.value })
                      }
                    />
                  </Field>
                </div>
              </div>
            ))}
            <button type="button" onClick={addInventoryItem} className="btn-quiet w-full">
              <Plus size={16} aria-hidden />
              Add item
            </button>
          </div>
        )}
      </Card>

      <Card title="Shopping list">
        {entries.length === 0 ? (
          <p className="text-sm text-ink-soft">
            Add items with a &ldquo;per person&rdquo; amount to see what you need to buy.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col">
              {entries.map((entry) => (
                <li key={entry.itemId} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="min-w-0 flex-1 text-sm text-ink">
                    {entry.name}
                    <span className="text-ink-faint"> · {entry.unit}</span>
                  </span>
                  <span
                    className={`tnum text-sm font-semibold ${
                      entry.gap == null
                        ? "text-sky"
                        : entry.gap === 0
                          ? "text-sage"
                          : "text-ochre"
                    }`}
                  >
                    {entry.gap == null
                      ? "check"
                      : entry.gap === 0
                        ? "have enough"
                        : `buy ${entry.gap}`}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button type="button" onClick={handleCopyList} className="btn-quiet flex-1">
                {copied ? "Copied" : "Copy list"}
              </button>
              <button type="button" onClick={handleDownloadList} className="btn-quiet flex-1">
                <Download size={16} aria-hidden />
                Save as text
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Medicines">
        <p className="mb-3 text-sm text-ink-soft">
          Names and amounts only — doses are never stored here.
        </p>
        {prep.medicines.length === 0 ? (
          <p className="text-sm text-ink-faint">No medicines listed yet.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {prep.medicines.map((med) => (
              <div key={med.id} className="rounded-lg border border-rule p-3">
                <div className="flex gap-2">
                  <input
                    className="field-input flex-1"
                    aria-label="Medicine name"
                    placeholder="Medicine name"
                    value={med.name}
                    maxLength={120}
                    onChange={(e) => updateMedicine(med.id, { name: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn-ghost h-11 w-11 shrink-0 p-0"
                    aria-label={`Remove ${med.name || "medicine"}`}
                    onClick={() => removeMedicine(med.id)}
                  >
                    <Trash2 size={17} aria-hidden />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label="Type">
                    <select
                      className="field-input"
                      value={med.kind}
                      aria-label="Type"
                      onChange={(e) =>
                        updateMedicine(med.id, {
                          kind: e.target.value as MedicineItem["kind"],
                        })
                      }
                    >
                      <option value="prescription">Prescription</option>
                      <option value="overTheCounter">Over the counter</option>
                    </select>
                  </Field>
                  <Field label="On hand" hint="blank = unknown">
                    <input
                      className="field-input tnum"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="?"
                      value={med.amount ?? ""}
                      onChange={(e) =>
                        updateMedicine(med.id, { amount: parseCount(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label="Unit">
                    <input
                      className="field-input"
                      placeholder="e.g. packets"
                      value={med.unit}
                      maxLength={24}
                      onChange={(e) => updateMedicine(med.id, { unit: e.target.value })}
                    />
                  </Field>
                  <Field label="Note" hint="e.g. where kept">
                    <input
                      className="field-input"
                      placeholder="Keep in the kitchen drawer"
                      value={med.note}
                      maxLength={200}
                      onChange={(e) => updateMedicine(med.id, { note: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        )}
        <button type="button" onClick={addMedicine} className="btn-quiet mt-3 w-full">
          <Plus size={16} aria-hidden />
          Add medicine
        </button>
      </Card>

      <Card title="Documents">
        <p className="mb-3 text-sm text-ink-soft">
          Passport, insurance, medication details — and where the copies live.
        </p>
        {prep.documents.map((doc) => (
          <div key={doc.id} className="flex flex-col gap-2 rounded-lg border border-rule p-3">
            <div className="flex gap-2">
              <input
                className="field-input flex-1"
                aria-label="Document name"
                placeholder="Document name"
                value={doc.name}
                maxLength={120}
                onChange={(e) => updateDocument(doc.id, { name: e.target.value })}
              />
              <button
                type="button"
                className="btn-ghost h-11 w-11 shrink-0 p-0"
                aria-label={`Remove ${doc.name || "document"}`}
                onClick={() => removeDocument(doc.id)}
              >
                <Trash2 size={17} aria-hidden />
              </button>
            </div>
            <input
              className="field-input"
              aria-label="Where the copy is kept"
              placeholder="Where the copy is kept"
              value={doc.location}
              maxLength={120}
              onChange={(e) => updateDocument(doc.id, { location: e.target.value })}
            />
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={doc.haveCopy}
                onChange={(e) => updateDocument(doc.id, { haveCopy: e.target.checked })}
              />
              I have a copy to hand
            </label>
          </div>
        ))}
        <button type="button" onClick={addDocument} className="btn-quiet mt-3 w-full">
          <Plus size={16} aria-hidden />
          Add document
        </button>
      </Card>

      <Card title="Contacts">
        <p className="mb-3 text-sm text-ink-soft">
          People to reach in an emergency — keep a paper copy too.
        </p>
        {prep.contacts.map((contact) => (
          <div key={contact.id} className="mb-3 rounded-lg border border-rule p-3">
            <div className="flex gap-2">
              <input
                className="field-input flex-1"
                aria-label="Contact name"
                placeholder="Name"
                value={contact.name}
                maxLength={120}
                onChange={(e) => updateContact(contact.id, { name: e.target.value })}
              />
              <button
                type="button"
                className="btn-ghost h-11 w-11 shrink-0 p-0"
                aria-label={`Remove ${contact.name || "contact"}`}
                onClick={() => removeContact(contact.id)}
              >
                <Trash2 size={17} aria-hidden />
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                className="field-input"
                aria-label="Role"
                placeholder="Role (e.g. neighbour)"
                value={contact.role}
                maxLength={120}
                onChange={(e) => updateContact(contact.id, { role: e.target.value })}
              />
              <input
                className="field-input tnum"
                aria-label="Phone number"
                placeholder="Phone number"
                inputMode="tel"
                value={contact.phone}
                maxLength={40}
                onChange={(e) => updateContact(contact.id, { phone: e.target.value })}
              />
              <input
                className="field-input col-span-2"
                aria-label="Note"
                placeholder="Note"
                value={contact.note}
                maxLength={200}
                onChange={(e) => updateContact(contact.id, { note: e.target.value })}
              />
            </div>
          </div>
        ))}
        <button type="button" onClick={addContact} className="btn-quiet w-full">
          <Plus size={16} aria-hidden />
          Add contact
        </button>
      </Card>

      <Card title="Review & notes">
        <div className="flex flex-col gap-4">
          <Field label="Next kit review" hint="aim for every six months">
            <input
              className="field-input tnum"
              type="date"
              value={prep.kitReviewDate}
              onChange={(e) => patchPreparedness({ kitReviewDate: e.target.value })}
            />
          </Field>
          <Field label="Hygiene plan" hint="washing, toilets, waste">
            <textarea
              className="field-input min-h-[4.5rem]"
              value={prep.hygienePlan}
              maxLength={500}
              onChange={(e) => patchPreparedness({ hygienePlan: e.target.value })}
            />
          </Field>
          <Field label="Staying warm" hint="blankets, layers, safe heat">
            <textarea
              className="field-input min-h-[4.5rem]"
              value={prep.heatPlan}
              maxLength={500}
              onChange={(e) => patchPreparedness({ heatPlan: e.target.value })}
            />
          </Field>
          <Field label="Water plan" hint="where to find and store water">
            <textarea
              className="field-input min-h-[4.5rem]"
              value={prep.waterPlan}
              maxLength={500}
              onChange={(e) => patchPreparedness({ waterPlan: e.target.value })}
            />
          </Field>

          <div className="border-t border-rule pt-4">
            <button
              type="button"
              onClick={handleDownloadReminders}
              className="btn-quiet w-full"
            >
              <CalendarPlus size={16} aria-hidden />
              {remindersSaved
                ? "Reminders saved"
                : "Add reminders to your calendar (.ics)"}
            </button>
            <p className="mt-2 text-xs text-ink-faint">
              A calendar file with your plan and kit review dates plus supply
              expiry dates. Titles are generic — no names or notes — so
              it&rsquo;s safe to import into any calendar app.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
