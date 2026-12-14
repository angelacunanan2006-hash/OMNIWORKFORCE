import { useCallback, useRef, useState } from "react";
import { checkAiFile, filesToPayload } from "../../utils/aiAttachmentRules";

/**
 * Files picked for the next AI message. Nothing is read or sent until the person presses Send.
 * `take()` hands back what to send and clears the list; `put()` restores it if sending failed to start.
 */
export function useAiAttachments() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const counter = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const add = useCallback((fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    let next = [...itemsRef.current];
    let problem = "";
    for (const file of incoming) {
      const total = next.reduce((sum, item) => sum + item.size, 0);
      const message = checkAiFile(file, { count: next.length, total });
      if (message) {
        problem = message;
        continue;
      }
      counter.current += 1;
      next.push({ id: `f${counter.current}`, file, name: file.name, size: file.size });
    }
    itemsRef.current = next;
    setItems(next);
    setError(problem);
  }, []);

  const remove = useCallback((id) => {
    const next = itemsRef.current.filter((item) => item.id !== id);
    itemsRef.current = next;
    setItems(next);
    setError("");
  }, []);

  const clear = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
    setError("");
  }, []);

  /** Reads the picked files and returns `[{ name, data }]`; empties the tray. */
  const take = useCallback(async () => {
    const current = itemsRef.current;
    if (!current.length) return [];
    const payload = await filesToPayload(current);
    itemsRef.current = [];
    setItems([]);
    setError("");
    return payload;
  }, []);

  return { items, error, setError, add, remove, clear, take };
}
