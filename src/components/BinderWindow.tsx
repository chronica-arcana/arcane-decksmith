import { useEffect, useState } from "react";
import { loadCollection } from "../db";
import type { CardRecord } from "../types";
import BinderView from "./BinderView";
import CardDetailsModal from "./CardDetailsModal";

/** Eigenes Fenster mit dem Sammelordner (siehe openBinderWindow). */
export default function BinderWindow({ uid }: { uid: string }) {
  const [cards, setCards] = useState<CardRecord[] | null>(null);
  const [error, setError] = useState("");
  const [openCard, setOpenCard] = useState<CardRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    document.title = "Sammelordner · Arcane Decksmith";
    loadCollection(uid)
      .then(loaded => { if (!cancelled) setCards(loaded); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, [uid]);

  if (error) return <div className="splash" role="alert">Die Sammlung konnte nicht geladen werden: {error}</div>;
  if (!cards) return <div className="splash">Sammelordner wird geladen…</div>;
  return (
    <main className="app binder-window">
      <BinderView cards={cards} onOpenCard={id => setOpenCard(cards.find(card => card.id === id) ?? null)} />
      {openCard && <CardDetailsModal card={openCard} onClose={() => setOpenCard(null)} />}
    </main>
  );
}
