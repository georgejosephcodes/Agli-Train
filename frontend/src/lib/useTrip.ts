import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, call, type Trip } from "./api";

/** Keeps one watched trip fresh. Every read and change goes through `refresh`, so a slow old answer never replaces a newer one. */
export function useTrip(id: string, initial: Trip | null, onGone: (text?: string) => void) {
  const [trip, setTrip] = useState(initial);
  const [problem, setProblem] = useState("");
  const newest = useRef(0), timer = useRef<number>(undefined), ended = useRef(0), gone = useRef(onGone);
  const stopping = useRef(false), writes = useRef(Promise.resolve());
  gone.current = onGone;

  const refresh = useCallback(async (method = "GET", body?: unknown) => {
    if (stopping.current) return;
    clearTimeout(timer.current);
    const mine = ++newest.current;
    let pause = 3000;
    try {
      const path = `/trips/${id}`;
      let next: Trip | undefined;
      if (method === "PATCH") {
        const write = writes.current.then(() => stopping.current ? undefined : call<Trip>(method, path, body));
        writes.current = write.then(() => {}, () => {});
        next = await write;
      } else next = await call<Trip>(method, path);
      if (!next || mine !== newest.current) return;
      setProblem("");
      setTrip(next);
      if (next.mode === "live") pause = 20_000;
      if (next.state === "Departed") {
        // The watcher runs once a minute, so its last alert can arrive after the clock stops.
        ended.current ||= Date.now();
        if (Date.now() - ended.current > 120_000) return;
        pause = 10_000;
      }
    } catch (error) {
      if (mine !== newest.current) return;
      if ((error as ApiError).status === 404) return gone.current("This trip has ended. Start a new one.");
      setProblem(`${(error as Error).message} The times below may be old.`);
      pause = 5000;
    }
    timer.current = window.setTimeout(refresh, pause);
  }, [id]);

  useEffect(() => {
    if (initial) timer.current = window.setTimeout(refresh, 3000);
    else refresh();
    return () => {
      clearTimeout(timer.current);
      newest.current++;
    };
  }, [refresh]); // `initial` only matters for the first answer

  const stop = async () => {
    if (stopping.current) return;
    stopping.current = true;
    clearTimeout(timer.current);
    const mine = ++newest.current;
    try {
      await call("DELETE", `/trips/${id}`);
      if (mine === newest.current) gone.current();
    } catch (error) {
      if (mine !== newest.current) return;
      if ((error as ApiError).status === 404) return gone.current();
      stopping.current = false;
      setProblem((error as Error).message);
      timer.current = window.setTimeout(refresh, 3000);
    }
  };
  return { trip, problem, refresh, stop };
}
