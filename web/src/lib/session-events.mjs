export function appendEventToSession(session, event) {
  if (session.id !== event.sessionId) return session;
  return { ...session, events: [...(session.events ?? []), event] };
}
