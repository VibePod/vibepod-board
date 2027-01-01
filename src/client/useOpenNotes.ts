import { useCallback, useEffect, useState } from "react";
import type { PlanDocument } from "../shared/types.js";
import { noteInAddress } from "./noteLinkUtils.js";

/**
 * Which notes are unfolded. All start folded but the one the address names: that
 * one is unfolded and brought into view, when the page opens and whenever the
 * address changes to another one.
 */
export const useOpenNotes = (isShown: boolean, notes: PlanDocument[]) => {
  const [openNoteIds, setOpenNoteIds] = useState<string[]>([]);
  // The note to bring into view. It has to wait until the notes are loaded.
  const [target, setTarget] = useState("");

  const showNote = useCallback((id: string) => {
    setOpenNoteIds((current) => [...new Set([...current, id])]);
    setTarget(id);
  }, []);

  useEffect(() => {
    const followAddress = () => {
      const id = noteInAddress(window.location.hash);
      if (id) showNote(id);
    };
    followAddress();
    // Going back or forward, and another address on the same page.
    window.addEventListener("popstate", followAddress);
    window.addEventListener("hashchange", followAddress);
    return () => {
      window.removeEventListener("popstate", followAddress);
      window.removeEventListener("hashchange", followAddress);
    };
  }, [showNote]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the note is there once the notes are loaded
  useEffect(() => {
    if (!isShown || !target) return;
    const note = document.getElementById(target);
    if (!note) return;
    note.scrollIntoView({ block: "start" });
    setTarget("");
  }, [isShown, target, notes]);

  return { openNoteIds, setOpenNoteIds, showNote };
};
