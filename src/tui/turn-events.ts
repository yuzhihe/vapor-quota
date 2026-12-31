/** Refresh remaining quota independently of reset notifications. */
export type SessionEvent = {
  location?: { directory?: string };
  data?: Record<string, unknown>;
};
type On = (type: string, handler: (event: SessionEvent) => void) => () => void;
export function listenForTurns(on: On, refresh: (sessionID: string) => void): () => void {
  const update = (event: SessionEvent) => {
    const id = event.data?.sessionID;
    if (typeof id === "string" && id) refresh(id);
  };
  const stops = ["session.execution.succeeded", "session.step.ended"].map((type) =>
    on(type, update),
  );
  return () => {
    for (const stop of stops) stop();
  };
}
