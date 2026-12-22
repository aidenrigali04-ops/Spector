-- M7 Meetings redesign, R1: how a meeting happens. Quick note starts a phone call or an in-person meeting on the
-- spot, and Home shows each meeting's way ("Phone", "In person", a video call). Unset means nobody said: a meeting
-- made from a calendar event reads it from the event's video link or place. The column follows the session's
-- policies: its organizer sets it, and whoever reads the meeting reads it.
alter table public.meeting_sessions
  add column medium text check (medium is null or medium in ('video', 'phone', 'in_person'));

comment on column public.meeting_sessions.medium is
  'How the meeting happens: video, phone or in_person; null when unsaid (an event''s link or place then says it).';
