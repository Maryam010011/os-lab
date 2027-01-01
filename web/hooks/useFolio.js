import { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { apiFetch } from "../api";
import { setStatus } from "../store";

/**
 * Custom hook managing SERVER STATE (live folio) and DERIVED HISTORICAL STATE (?v=N).
 * Ignores stale responses from previous folios or versions using a monotonic request token.
 * Historical views stay pinned to ?v=N and do not auto-poll.
 */
export function useFolio(id, pinnedVersion) {
  const [folio, setFolio] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState("");
  const reqSeq = useRef(0);
  const dispatch = useDispatch();

  const refresh = async () => {
    const seq = ++reqSeq.current;
    const atParam =
      pinnedVersion !== null && pinnedVersion !== undefined
        ? `?at=${pinnedVersion}`
        : "";
    try {
      const [s, ev] = await Promise.all([
        apiFetch(`api/folio/${id}${atParam}`),
        apiFetch(`api/folio/${id}/events`),
      ]);
      if (seq !== reqSeq.current) return;
      setFolio(s);
      setEvents(ev);
      setError("");
    } catch (err) {
      if (seq !== reqSeq.current || err.name === "AbortError") return;
      if (err.status === 401) {
        dispatch(setStatus({ status: "expired", message: "Session expired" }));
      } else if (err.status === 0) {
        dispatch(
          setStatus({ status: "disconnected", message: "Disconnected" }),
        );
      }
      setError(err.message);
    }
  };

  useEffect(() => {
    setFolio(null);
    setEvents([]);
    void refresh();
    if (pinnedVersion !== null && pinnedVersion !== undefined) return;
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [id, pinnedVersion]);

  return { folio, events, error, refresh };
}
