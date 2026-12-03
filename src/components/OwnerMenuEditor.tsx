"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, sortableKeyboardCoordinates, rectSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { DishPhoto } from "@/lib/types";
import { dedupeToPrimary } from "@/lib/dishGrouping";
import { applyOwnerPresentation, moveOwnerItem, ownerDishKey, parsePublicOwnerLayout, type OwnerPresentation, type PublicOwnerLayout } from "@/lib/ownerPresentation";

function SortableDish({ photo, index, count, rearranging, hidden, onMove, onEdit, onHide, onDelete }: {
  photo: DishPhoto; index: number; count: number; rearranging: boolean; hidden: boolean;
  onMove: (offset: number) => void; onEdit: () => void; onHide: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ownerDishKey(photo), disabled: !rearranging });
  const title = photo.dishName || "Unnamed food photo";
  return <article ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined }}
    className={`relative rounded-2xl border bg-[#191919] overflow-hidden ${isDragging ? "border-orange-400 shadow-2xl opacity-80" : rearranging ? "border-orange-400/60" : "border-white/10"}`}>
    <div className="relative aspect-square bg-white/5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={title} draggable={false} className={`w-full h-full object-cover ${hidden ? "opacity-35" : ""}`} />
      <span className="absolute top-2 left-2 rounded-full bg-black/80 px-2 py-1 text-xs font-bold">{hidden ? "Hidden" : index + 1}</span>
      {rearranging && <button ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag ${title} to reorder`}
        className="absolute right-2 top-2 min-w-11 min-h-11 rounded-xl bg-[var(--accent)] text-white text-2xl cursor-grab active:cursor-grabbing" style={{ touchAction: "none" }}>⠿</button>}
    </div>
    <div className="p-3">
      <p className="font-bold text-sm leading-snug">{title}</p>
      {rearranging ? <div className="flex gap-2 mt-2">
        <button aria-label={`Move ${title} earlier`} disabled={index === 0} onClick={() => onMove(-1)} className="min-h-11 flex-1 rounded-lg bg-white/10 disabled:opacity-25">←</button>
        <button aria-label={`Move ${title} later`} disabled={index === count - 1} onClick={() => onMove(1)} className="min-h-11 flex-1 rounded-lg bg-white/10 disabled:opacity-25">→</button>
      </div> : <div className="flex flex-wrap gap-1 mt-2">
        <button onClick={onEdit} className="min-h-11 px-2 rounded-lg bg-white/10 text-xs font-semibold">Edit description</button>
        <button onClick={onHide} className="min-h-11 px-2 rounded-lg bg-white/10 text-xs font-semibold">{hidden ? "Show" : "Hide"}</button>
        <button onClick={onDelete} className="min-h-11 px-2 text-red-300 text-xs">Delete…</button>
      </div>}
    </div>
  </article>;
}

export default function OwnerMenuEditor({ photos, value, onSave, onPublished, onClose }: {
  photos: DishPhoto[]; value: OwnerPresentation; onSave: (value: OwnerPresentation) => boolean; onPublished: (layout: PublicOwnerLayout) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const [rearranging, setRearranging] = useState(false);
  const [editing, setEditing] = useState<DishPhoto | null>(null);
  const [description, setDescription] = useState("");
  const [deleting, setDeleting] = useState<DishPhoto | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const primary = useMemo(() => dedupeToPrimary(applyOwnerPresentation(photos, { ...draft, hidden: [] })).primary, [photos, draft]);
  const displayed = showHidden ? primary.filter((photo) => draft.hidden.includes(ownerDishKey(photo))) : primary.filter((photo) => !draft.hidden.includes(ownerDishKey(photo)));
  const order = displayed.map(ownerDishKey);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  const move = (from: string, to: string) => {
    setDraft((current) => ({ ...current, order: [...moveOwnerItem(order, from, to), ...current.order.filter((key) => !order.includes(key))] }));
    setMessage("Order updated. Save changes when you’re done.");
  };
  const close = () => {
    if (publishing) return;
    const hasDescriptionDraft = editing && description !== (editing.dishDescription || "");
    if ((hasDescriptionDraft || JSON.stringify(value) !== JSON.stringify(draft)) && !window.confirm("Discard your unsaved menu changes?")) return;
    onClose();
  };
  async function publish(key: string) {
    setPublishing(true);
    setMessage("");
    try {
      const valid = new Set(photos.map(ownerDishKey));
      const response = await fetch("/api/management/lrays-layout", {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key.trim()}` },
        body: JSON.stringify({ order: draft.order.filter((item) => valid.has(item)), showHero: draft.showHero !== false }),
      });
      const result = await response.json();
      const layout = parsePublicOwnerLayout(result.layout);
      if (!response.ok || !layout) { setMessage(result.error || "Layout could not be published."); return; }
      onPublished(layout);
      onSave({ ...draft, ...layout });
      setDraft({ ...draft, ...layout });
      setPublishOpen(false);
      setMessage("Layout published. Diners will see it when they open or reload LRay’s.");
    } catch { setMessage("Layout could not be published. Try again."); }
    finally { setPublishing(false); }
  }
  return createPortal(<div className="fixed inset-0 z-[150] bg-black/80 flex justify-center items-end sm:items-center" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="owner-menu-title" className="w-full max-w-3xl h-[94dvh] sm:h-[90dvh] bg-[#111] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden outline-none"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !dragging) { if (editing) setEditing(null); else if (deleting) setDeleting(null); else close(); }
        if (event.key === "Tab") {
          const elements = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, input, [tabindex="0"]')).filter((element) => element.getClientRects().length);
          const first = elements[0], last = elements[elements.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panelRef.current)) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <header className="p-4 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3"><div className="flex-1"><p className="text-xs text-orange-300 font-semibold">Paid owner preview · this device only</p><h2 id="owner-menu-title" className="font-bold text-xl">Your visual menu</h2></div><button onClick={close} aria-label="Close owner editor" className="min-w-11 min-h-11 rounded-full bg-white/10">×</button></div>
        <p className="text-xs text-white/55 mt-2">Descriptions and hidden or deleted cards stay private. Publishing shares only the photo order and size setting.</p>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={draft.showHero !== false} onChange={(event) => setDraft({ ...draft, showHero: event.target.checked })} className="h-4 w-4 accent-orange-500" />
          Large first photo
        </label>
        <div className="flex gap-2 mt-3"><button onClick={() => { setRearranging(!rearranging); setShowHidden(false); }} aria-pressed={rearranging} className={`min-h-11 px-3 rounded-xl text-sm font-bold ${rearranging ? "bg-[var(--accent)]" : "bg-white/10"}`}>{rearranging ? "Done arranging" : "Rearrange"}</button>
          <button onClick={() => { setShowHidden(!showHidden); setRearranging(false); }} aria-pressed={showHidden} className="min-h-11 px-3 rounded-xl bg-white/10 text-sm">{showHidden ? "Visible dishes" : `Hidden (${draft.hidden.filter((key) => !draft.deleted.includes(key)).length})`}</button></div>
        {rearranging && <p className="text-xs text-orange-200 mt-2">Drag the orange handles, or use the arrows. The first card stays first in either layout.</p>}
      </header>
      <div className="flex-1 overflow-y-auto p-4">
        {editing ? <form onSubmit={(event) => { event.preventDefault(); setDraft((current) => ({ ...current, descriptions: { ...current.descriptions, [ownerDishKey(editing)]: description.trim() } })); setEditing(null); setMessage("Description updated. Save changes when you’re done."); }}>
          <h3 className="font-bold text-lg">{editing.dishName || "Food photo"}</h3><label htmlFor="owner-description" className="block text-sm mt-4 mb-2">Dish description</label>
          <textarea autoFocus id="owner-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={6} className="w-full rounded-xl bg-white/10 p-3 text-white" />
          <p className="text-xs text-white/40 mt-1">{description.length}/2000 · Plain text, shown with every photo of this dish.</p>
          <div className="flex gap-2 mt-4"><button type="submit" className="min-h-11 px-4 rounded-xl bg-[var(--accent)] font-bold">Use description</button><button type="button" onClick={() => setEditing(null)} className="min-h-11 px-4 rounded-xl bg-white/10">Cancel</button></div>
        </form> : deleting ? <section>
          <h3 className="text-xl font-bold">Delete {deleting.dishName || "this photo set"}?</h3>
          <p className="mt-3 text-sm text-white/65">This permanently removes the dish and its photo set from this device’s preview. You cannot restore it with Show. Public photos and customer contributions are not deleted.</p>
          <p className="mt-3 text-sm">Just taking it off the menu? Use Hide instead.</p>
          <label htmlFor="delete-confirm" className="block text-sm mt-4">Type DELETE to confirm</label><input autoFocus id="delete-confirm" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="w-full rounded-xl bg-white/10 p-3 mt-2" />
          <div className="flex gap-2 mt-4"><button disabled={confirmation !== "DELETE"} onClick={() => { const key = ownerDishKey(deleting); setDraft((current) => ({ ...current, deleted: [...current.deleted, key], hidden: current.hidden.filter((item) => item !== key) })); setDeleting(null); setConfirmation(""); setMessage("Deleted from preview. Save changes to keep it."); }} className="min-h-11 px-4 rounded-xl bg-red-600 disabled:opacity-30 font-bold">Delete permanently</button><button onClick={() => setDeleting(null)} className="min-h-11 px-4 rounded-xl bg-white/10">Cancel</button></div>
        </section> : <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setDragging(true)} onDragCancel={() => setDragging(false)} onDragEnd={({ active, over }) => { setDragging(false); if (over) move(String(active.id), String(over.id)); }}>
          <SortableContext items={order} strategy={rectSortingStrategy}><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {displayed.map((photo, index) => <SortableDish key={ownerDishKey(photo)} photo={photo} index={index} count={displayed.length} hidden={showHidden} rearranging={rearranging}
              onMove={(offset) => move(ownerDishKey(photo), order[index + offset])}
              onEdit={() => { setEditing(photo); setDescription(photo.dishDescription || ""); }}
              onHide={() => { const key = ownerDishKey(photo); setDraft((current) => ({ ...current, hidden: current.hidden.includes(key) ? current.hidden.filter((item) => item !== key) : [...current.hidden, key] })); setMessage(showHidden ? "Dish restored. Save changes to keep it." : "Dish hidden. Find it under Hidden to restore it."); }}
              onDelete={() => { setDeleting(photo); setConfirmation(""); }} />)}
          </div></SortableContext>
          {!displayed.length && <p className="py-12 text-center text-white/50">{showHidden ? "No hidden dishes." : "No visible dishes."}</p>}
        </DndContext>}
      </div>
      <footer className="border-t border-white/10 p-4 shrink-0" style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <p role="status" className="text-xs text-white/65 mb-2 min-h-4">{message}</p>
        {publishOpen ? <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void publish(String(new FormData(event.currentTarget).get("layoutKey") ?? "")); }}>
          <input aria-label="Private publishing key" name="layoutKey" type="password" required autoComplete="off" maxLength={64} className="min-h-11 min-w-0 flex-1 rounded-lg bg-white/10 px-2" placeholder="Private publishing key" />
          <button disabled={publishing || !!editing || !!deleting} className="min-h-11 rounded-lg bg-[var(--accent)] px-3 font-bold disabled:opacity-35">Publish</button>
          <button type="button" disabled={publishing} onClick={() => setPublishOpen(false)} className="min-h-11 px-2">Cancel</button>
        </form> : <div className="grid grid-cols-2 gap-2">
          <button disabled={!!editing || !!deleting} onClick={() => { if (onSave(draft)) onClose(); else setMessage("Could not save on this device. Your draft is still here; free storage and try again."); }} className="min-h-12 rounded-xl bg-white/10 font-bold disabled:opacity-35">Save preview</button>
          <button disabled={!!editing || !!deleting} onClick={() => setPublishOpen(true)} className="min-h-12 rounded-xl bg-[var(--accent)] font-bold disabled:opacity-35">Publish layout</button>
        </div>}
      </footer>
    </div>
  </div>, document.body);
}
