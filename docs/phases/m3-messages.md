# M3: Messages (Slack) build brief

> **For agentic workers:** use superpowers:executing-plans (or superpowers:subagent-driven-development with few agents) to build this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Messages becomes the firm's internal Slack, close enough that someone who lives in Slack feels at home within a minute: the rail, the sidebar of channels and direct messages, the conversation, threads, reactions, unread state, Activity, Later and search, live between browsers. Every client and matter has its own channel, and @Spector can join any conversation.

**Architecture:** New migrations add channels, members, messages with their edit history, mentions, reactions, read markers, threads, saved items, drafts, files and preferences, each with RLS and a PGlite test. Writes go through SQL functions (`message_post`, `message_edit`, `channel_mark_read`…) that check access and write as the caller. Live updates use Supabase Realtime: Postgres Changes for messages and reactions (RLS decides who receives each row), Broadcast for typing, Presence for who is active. Pure logic (grouping, unread, merging live and fetched messages, channel names, the message format, search syntax) lives in `@spector/core/messages` with Vitest tests. Pages are server components under `/messages`; the conversation, composer and thread panel are client components in `apps/web/src/components/messages/`.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Supabase (Postgres 17, PostgREST, Realtime, Storage), Tiptap 3 MIT packages for the composer, `react-virtuoso` for the message list, `emojibase-data` for emoji, Vitest, PGlite, and Playwright with axe, using two browser contexts for live tests.

**Spec:** the [Messages (Slack) blueprint](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL#c677a272-d040) in the Product Development Plan, and M3's row in `docs/PLAN.md` §6: "Chat in real time in a matter's channel from two browsers, reply in threads, and ask @Spector to summarize a 30-reply thread." The blueprint's Small list is the bar: nothing on it may be missing at acceptance.

## Global constraints

Everything in Start here applies. On top of it:

- **Slack's frame in Spector's colors.** A narrow Messages rail (Home, DMs, Activity, Later, More, and your avatar with status at the foot), the sidebar, the conversation, and a right panel for threads, channel details and profiles. The app's own rail collapses to icons while you're in Messages, so there are never two wide rails. No aubergine: Slack's layout, Spector's white and blue.
- **Opens on a conversation.** Messages opens on the channel you last had open, or on #firm-general with the composer focused for a first visit or a new firm. Never a redirect to the chat.
- **Internal only.** Only members of the firm can be in a channel. Clients reach the firm through the portal (Phase 3); co-counsel guests come after go-live.
- **One access check.** Until Phase 1, public channels (the firm channel, client, matter and open channels) are readable by every member of the firm; private channels and direct messages are readable by their members only, from day one. Every read path (tables, views, search, live updates, link previews, Activity, notifications) goes through one SQL function, `private.can_read_channel(channel_id)`, so Phase 1 adds matter teams and walls in one place.
- **Nothing is erased from the app.** A delete keeps the row with `deleted_at` and its earlier text in `message_edits`; legal hold (Slice 5) blocks even that.
- **Messages are data, not HTML.** A message body is a restricted ProseMirror JSON document (`body`) plus its plain text (`body_text`) for search, previews and notifications, at most 40,000 characters. Our renderer draws it; nothing is ever inserted as HTML.
- **Exactly once on screen.** Every send carries a `client_msg_id`. The list merges fetched, optimistic and live rows by id, so a message never shows twice or out of order, even after a reconnect.
- **Fast with long history.** A channel with 10,000 messages opens at its newest messages, the first screenful within 300 ms locally (a Playwright timing test). Older pages load while scrolling up without the view jumping, and typing stays under 16 ms a keystroke.
- **Times in the firm's time zone,** as Clients does: "Today", "Yesterday" and dates in dividers, "4:10 PM" beside a message.
- **Slack's words where they're plain:** Reply in thread, Also send to #channel, Mark unread, Remind me about this, Copy link, Jump to unread, Mark as read. Spector's copy rules everywhere else.

## Review focus

The reviewer checks these first. Each is pinned by tests named in the tasks.

1. **Text people actually type:** `<script>alert(1)</script>`, `*_~nested~_*`, a URL with parentheses, a message of only emoji, right-to-left text, 40,001 characters, `@here` in a direct message. It renders as text, never as HTML; links stay inside their bounds; the cap refuses with a clear message. Pinned by the renderer and `message_post` tests in Tasks 1 and 3.
2. **Live delivery out of order or twice:** a message arrives live before the sender's insert returns, arrives twice, or the laptop sleeps and reconnects. No duplicates, order by `(created_at, id)`, and gaps filled by fetching everything after the newest message held. Pinned by `mergeMessages` tests in Task 3 and the two-browser test in Task 7.
3. **Unread counts that drift:** your own messages never count; the read marker only moves forward; reading in one tab clears the other; a deleted message drops out of the count; a thread reply counts in the channel only when also sent to it. Pinned by the `channel_sidebar` tests in Task 1 and the e2e in Task 7.
4. **Private things reaching the wrong person:** a private channel's or a direct message's text never reaches a non-member through a query, a live update, search, Activity, a link preview, a reaction list or a thread count. Pinned by the RLS tests in Task 1 and a live test with a non-member subscribed in Task 7.
5. **Edits and deletes mid-conversation:** editing a message someone is replying to; deleting a thread's first message keeps its replies under "This message was deleted."; an edit arriving live replaces the text in place without moving it. Pinned in Tasks 1 and 3.
6. **The firm's time zone:** a message at 11:30 pm New York time sits under that day's divider, and "Yesterday" turns over at the firm's midnight. Pinned by `groupMessages` tests in Task 3.

## Slices

M3 ships in seven slices. Each ends with working software, green tests and a local commit. Slice 1 is written task by task below; the rest are outlined and get their tasks when they start.

| Slice | What you can do at the end |
| --- | --- |
| **1. The frame and live channels** | Open Messages in the seeded firm on #firm-general. See the sidebar of channels and direct messages with unread counts, and open any client's or matter's channel from the sidebar or its record. Read history with grouping, dividers and the New line; post, edit with ↑ and delete; watch messages and typing arrive live in a second browser |
| 2. The composer and the message | Format from the toolbar or by typing markdown; autocomplete @ people, @here and @channel, # channels, : emoji and record chips; attach files and images; keep a draft per channel and find it in Drafts & sent; schedule a send; react and see who reacted; copy a link, pin, set the topic; see links to records unfold for people who may open them |
| 3. Threads, direct messages and Activity | Reply in a thread in the right panel and also send to the channel; follow threads and work the Threads view; start direct and group messages; set a status and see who's active; work Activity (mentions, threads, reactions); mark unread; save for Later with reminders; create or link a task from a message |
| 4. Channels and the sidebar | Create, browse, join, leave, rename and archive channels, public or private; manage members in channel details; arrange the sidebar into your own sections; set notifications per channel, mute, and pause with Do not disturb; jump with ⌘K and use every shortcut on the shortcut sheet |
| 5. Search, history and holds | Search messages, files, channels and people with filters and Slack's modifiers; see a message's edit history; set firm retention and put a matter on legal hold; export a matter's messages; write offline and send on reconnect; use Messages on a phone |
| 6. AI in Messages (being built) | @Spector in a channel or thread, Catch me up, Thread summary, Search answers, Action items and the Spector direct message, each through the gateway with its run in the AI work log |
| 7. Acceptance | The side-by-side review against Slack, a screen-reader pass, the phone layout, and the acceptance list as Playwright tests |

## Calls made where the blueprint is silent

- **Two rails, not three.** The app rail already shows the firm, so the Messages rail starts at Home. The app rail collapses to icons inside Messages and comes back when you leave.
- **Seven kinds of channel.** `general` (#firm-general: every member, can't be left, renamed or archived), `client`, `matter`, `open` (anyone in the firm can join), `private` (by invitation), `dm` (two people, or a note to yourself) and `group_dm` (3 to 9 people).
- **Record channels name themselves.** A client's channel takes the client's name (`#acme-corp`), a matter's takes its title (`#vendor-nda`); a taken name adds the matter number (`#vendor-nda-1001-014`). They follow the record's renames and can't be renamed by hand. The channel header shows the record as a chip that opens in the preview panel, and the record gains an Open channel action.
- **Record channels follow the record's life.** Closing a matter archives its channel (read-only, with a banner, and Unarchive for admins); reopening it unarchives. Deleting a client or matter archives its channel; restoring the record brings it back.
- **Who's in a record channel until Phase 1:** the matter's lead and originating attorney (the client's responsible attorney for a client channel), plus anyone who posts or joins. Everyone in the firm can find and read it. Phase 1 makes the matter team the members and hides walled channels entirely.
- **Every member is in #firm-general,** joins it on arrival, and can't leave it.
- **A deleted message always leaves a line.** "This message was deleted." stays in place, as the blueprint says, even for a message without replies. Authors delete their own; owners and admins can delete any. Edits have no time limit.
- **Grouping:** one person's messages within 5 minutes sit under one name, broken by a date divider, a system line or a thread reply sent to the channel.
- **Read when seen.** Opening a channel marks it read up to the newest message once the list settles at the bottom. The New line stays until you leave the channel. Esc marks the open channel read; Shift+Esc marks everything read.
- **Standard emoji only.** No custom emoji. They go by Slack's shortcodes, and the picker leads with your recent ones. Your recent emoji and skin tone are kept in the browser.
- **Files are attachments, not firm documents.** They live in a private Storage bucket, `message-files`, read through the same channel check; 50 MB per file. Images preview inline and open full size; PDFs open in a new tab (Slice 2). Save to the matter's documents arrives with Phase 1's document storage.
- **The Spector entry is in the sidebar from Slice 1.** Until Slice 6 it opens the main chat; Slice 6 brings that conversation inside Messages. A missing entry would read as a missing feature.
- **Notifications stay in the app until go-live:** sidebar badges, Activity, the count in the browser tab's title, and desktop notifications for people who allow them. Email digests and phone push wait for hosting.
- **Presence:** Active while the tab is in use; Away after 10 minutes without input or while the tab is hidden. A status drawn from the calendar ("In court until 2 PM") arrives after M2 Calendar.
- **A few slash commands, in Slice 4:** `/remind`, `/topic`, `/invite`, `/leave`, `/mute`, `/status` and `/dnd`. No apps or bots.
- **Not built:** huddles (Phase 7), canvases and lists (documents live in Docs), workflows (Clients' stage automations post to channels in Phase 3), custom emoji, clips, polls, and Slack Connect (co-counsel guests come after go-live). User groups such as @litigation wait for Phase 1's teams.

## Slack, surface by surface

This is the reverse-engineering inventory: every surface of Slack's desktop app, what Spector builds for it, and the slice it lands in. Before each slice's screenshot review, put Slack beside Spector for the surfaces that slice owns and close every gap.

| Surface | What Slack does | What Spector builds | Slice |
| --- | --- | --- | --- |
| Rail | Workspace switcher, Home, DMs, Activity, Later, More, a + button, your avatar | Home and DMs; then Activity and Later; then More (Files, Channels, People) and + (New message, Create a channel). Avatar with status and presence menu | 1, 3, 4 |
| Sidebar header | Workspace name with its menu, and a compose button | The firm's name with Preferences and Shortcuts; New message (⌘N) | 1, 2 |
| Sidebar top rows | Threads, Huddles, Drafts & sent, Directories | Threads and Drafts & sent, each added when its slice lands, never shown disabled | 2, 3 |
| Sidebar sections | Channels, Direct messages, Apps and your own sections; collapse, drag, unreads only, sort | Channels, Direct messages and Spector, collapsible; your own sections, dragging and Unreads only | 1, 4 |
| Channel row | Bold when unread, a mention badge, dimmed when muted, a lock when private | The same, with a small record mark on client and matter channels | 1 |
| Conversation header | Name with a details menu, topic, member faces and count, huddle, tabs (Messages, Files, Pins), bookmarks | Name and topic, the record chip, member faces and count; tabs Messages, Files and Pins; the details panel. No huddle, no bookmarks bar | 1, 2, 4 |
| Message | Avatar, name, time, text, (edited), reactions, a thread summary with faces and last reply time | The same | 1 to 3 |
| Hover toolbar | Three quick reactions, add reaction, reply in thread, forward, save for later; More: mark unread, remind, copy link, pin, edit, delete | The same without Forward, which waits for Phase 1's walls; Copy link covers sharing | 2, 3 |
| Composer | Formatting toolbar, attach, emoji, @, Send with a schedule menu; Enter sends, Shift+Enter breaks, ↑ edits | Enter, Shift+Enter, ↑ and a plain field first; the full toolbar, markdown as you type, attach, emoji, autocomplete and scheduling next | 1, 2 |
| Typing | "Priya is typing…" under the composer | The same, two names at most, then "Several people are typing" | 1 |
| Unread | A New line, a Jump to unread banner with Mark as read, All unreads | The same | 1, 4 |
| Thread panel | The first message, replies, a reply box, Also send to #channel, follow and unfollow | The same | 3 |
| Threads view | Every followed thread with its new replies inline | The same | 3 |
| DMs view | Every direct message with its last line | The same | 3 |
| Activity | Mentions, threads, reactions and invitations, with an Unreads toggle | The same | 3 |
| Later | Saved messages with reminders, in progress, archived and completed | The same | 3 |
| Search | Modifiers (`in:`, `from:`, `has:`, `before:`, `after:`, `during:`, `is:thread`), filters, and tabs for messages, files, channels and people | The same, on Postgres full-text search | 5 |
| Quick switcher | ⌘K jumps to a channel or person | Spector's command palette lists channels and people while you're in Messages | 4 |
| Profile card | Avatar, title, local time, status, Message, View profile | The same, plus the person's open matters as chips | 3 |
| Channel details | About, Members, Settings (notifications, leave, archive) | The same; a record channel's About shows its record | 4 |
| Channel browser | Every channel you can join, searchable | The same | 4 |
| Status and presence | Active or away, a status with emoji and a clear time, pause notifications | Presence first; status next; Do not disturb with a schedule last | 1, 3, 4 |
| Preferences | Notifications, sidebar, themes, messages and media, accessibility, mark as read | Notifications, Sidebar, Mark as read and Accessibility only | 4 |
| Keyboard | ⌘K, ⌘N, Alt+↑ and ↓, Alt+Shift+↑ and ↓, Esc, Shift+Esc, ⌘⇧A, ⌘⇧T, ⌘⇧M, ⌘⇧K, ⌘., ⌘/, ⌘\[ and ⌘\], ↑ | The same set, on the shortcut sheet (⌘/) | 1, 4 |
| Link previews | Pages and apps unfold into cards | Spector records only (client, matter, document, event, invoice), shown only to people who may open them; outside links stay plain | 2 |
| Retention, legal hold, export | Enterprise plan features | Firm retention rules, legal hold per matter, discovery export per matter | 5 |
| Phone and offline | Mobile apps with bottom tabs | The phone layout with Home, DMs, Activity and You; a send queue while offline | 5 |
| Huddles, canvases, lists, workflows, apps, clips, Slack Connect | Calls, documents, trackers, automations, integrations, video notes, other companies | Not built here (see the calls above) | none |

## Data

Every table carries `workspace_id`, has RLS that reads through `private.can_read_channel`, and gets a test file in `packages/db/test/`. Writes that need checks go through SQL functions running as the caller.

The message table is `channel_messages`, because `public.messages` already holds Spector's chat (conversations with the assistant). Every other new name starts with `channel_` or `message_`, and none is taken yet. Migration versions follow the rule in [m3-m5-start-here.md](m3-m5-start-here.md): each sorts after the newest file in `supabase/migrations/` on `origin/main`.

| Table or function | What it holds or does | Slice |
| --- | --- | --- |
| `channels` | Kind, name (unique in the firm), topic, description, `client_id`, `matter_id`, `dm_key` (sorted member ids, unique per firm), creator, `archived_at`, `last_message_at` | 1 |
| `channel_members` | Channel, member, role (member or manager), joined, `last_read_message_id`, `last_read_at` | 1 |
| `channel_messages` | Channel, author (a member, Spector or the system), kind (message, joined, left, topic, renamed, archived), `body`, `body_text`, a search vector, `client_msg_id` (unique per author), `created_at`, `edited_at`, `deleted_at`, `deleted_by`; later `thread_parent_id`, `also_in_channel`, `reply_count`, `last_reply_at`, `reply_authors` | 1, 3 |
| `message_edits` | Every earlier version of a message, append-only for everyone | 1 |
| `message_mentions` | Each person, @here or @channel a message mentions, taken from the body's mention nodes by `message_post` itself, never from the browser | 1 |
| `message_reactions`, `message_pins` | One row per person, message and emoji; pins per channel | 2 |
| `message_files` and the `message-files` bucket | Attachments with name, type, size and image dimensions | 2 |
| `message_drafts`, `scheduled_messages` | A draft per person and conversation; sends waiting for their time | 2 |
| `thread_follows`, `saved_messages`, `member_status`, `message_prefs` | Followed threads with their read point; Later with reminders and state; status, clear time and away, then pauses and quiet hours; when you last looked at Activity, then your preferences | 3, 4 |
| `message_tasks` | A task made from or linked to a message: the message's version, who linked it, and the reply that told the thread | 3 |
| `channel_prefs`, `sidebar_sections` | For each person: what they're notified about in a conversation, whether it's muted and which of their sections it's in; the sections and their order | 4 |
| `channel_redirects` | Where a merged client's channel went, for links to it | 4 |
| `retention_rules`, `matter_holds` | The firm's retention per kind of channel; holds that stop any deletion on a matter's channels | 5 |
| `private.can_read_channel(channel_id)`, `private.can_post(channel_id)` | The one access check, and posting rules (not archived, a member of a private channel) | 1 |
| `message_post`, `message_edit`, `message_delete` | Write as the caller, record mentions, keep history, refuse what the caller may not do; `message_post` is idempotent on `client_msg_id` | 1 |
| `channel_mark_read`, `thread_mark_read`, `message_mark_unread` | Move the caller's read marker (forward only, unless marking unread) | 1, 3 |
| `channel_open_dm`; `channel_create`, `channel_join`, `channel_leave`, `channel_add`, `channel_remove`, `channel_rename`, `channel_archive` and the rest of Slice 4's Task 2 | Conversations and channel management | 3, 4 |
| `channel_sidebar` view | Per viewer: each channel they're in, with unread and mention counts and `last_message_at` | 1 |
| `message_search` | Search with Slack's modifiers parsed in core (Activity reads the tables themselves) | 5 |

Triggers do the bookkeeping: a firm channel for every firm with every member in it; a channel for each new client and matter (and, in the migration, for every existing one); archiving with the record; `last_message_at`; thread counters.

**Live updates.** The migration adds `channel_messages`, `message_reactions` and `channel_members` to the `supabase_realtime` publication. The browser subscribes with Postgres Changes to the open channel's messages (`channel_id=eq.…`) and to the firm's new messages for sidebar badges (`workspace_id=eq.…`); Realtime sends each row only to subscribers whose RLS lets them read it. Nothing is hard-deleted, which matters: Realtime can't filter delete events by RLS. Typing uses Broadcast on a private topic per channel, and presence uses Presence on a private topic per firm, both authorized by policies on `realtime.messages` that call the same access check. After a reconnect, the client fetches everything after the newest message it holds and reloads the sidebar. PGlite has no Realtime schema: wrap the publication change and the `realtime.messages` policies in a block that runs only when that schema exists, and keep the live behavior under Playwright.

## Rules from the master reference (owner, 2026-12-20)

From the master reference, pages 35 and 36 (F07 "Link reviewed meeting work to Messages" and W13 "Give a team decision one accountable task"). They hold in every slice, and each one is pinned by a test where it first applies.

- **Direct messages are isolated from everything else.** A direct or group message is never tied to a client or matter, never shown in another conversation, record, Activity row or search result of someone outside it, never shared into a channel, and never read as input by any other feature (including Slice 6's AI, which reads only the conversation it was asked in). Pinned from Slice 1 by the RLS tests (`channels_client` and `channels_matter` checks keep record links off DMs) and in Slices 3 and 5 by the Activity and search tests.
- **Removing someone from a channel hides it from them everywhere.** Once a person is removed from a private channel, a direct or group message, or loses access to a channel's client or matter, its link previews, copied links (`?m=` opens nothing), reply context, Activity rows, search results and live updates all stop reaching them, because every one of those reads goes through `private.can_read_channel`. Nothing is cached per person that could outlive the removal. Pinned in Slice 2 (previews, copied links), Slice 4 (removing a member) and Slice 5 (search).
- **Sharing a task or note into a channel posts a reference, never pasted content.** The message holds a record chip pointing at the task or note; the reader sees its live title and state only if they may open it. Before posting, the server rechecks that every member of the channel may see the item; if anyone can't, nothing is posted and the sharer is told who couldn't see it (by count, not by name, when the sharer can't see the member list). Pinned in Slice 3 with the task link.
- **Create or link a task from a message (Slice 3).** From a message's menu: link an existing open task or create one. The person picks the owner and the due date; nothing is guessed and no AI is involved. The task stores the message, its revision and the person who linked it; linking the same task twice keeps one link. A follow-up reply about the task goes through the reference rule above.
- **Messages stay internal.** Only firm members are in channels. Nothing in Messages sends, replies to or forwards anything outside the firm; client email is a separate module with its own review and delivery record, and a task linked from a message can't create an outside reply.

## Slice 1: the frame and live channels

### Calls made for this slice

- **The Slice 1 composer is a plain multi-line field** (Tiptap with paragraphs and line breaks only). Slice 2 adds formatting without changing how messages are stored.
- **Drafts live in memory in Slice 1:** they survive switching channels, not a reload. Slice 2 stores them.
- **Addresses use the channel's id,** `/messages/<channel id>`, because record channels rename with their records. The last channel you opened is kept in a cookie, so `/messages` lands there without a flash.
- **Sidebar order:** channels A to Z, direct messages by latest message, Spector last. Archived channels leave the sidebar; Slice 4's browser finds them.
- **History loads 50 messages at a time.**
- **Calls made while building (2026-12-20):**
  - **Live delivery is read, not pushed.** The app reaches Postgres through Supabase's transaction pooler (PGlite locally), which has no LISTEN/NOTIFY and no per-user Realtime, since the browser holds no Supabase session. So each tab holds one server-sent-events stream (`/api/messages/live`) that reads, as the viewer, everything changed since its cursor about every 0.7 s: `channel_messages.changed_at` (moved by every post, edit and delete), `channel_typing` and `member_presence` (migration `messages_live`). RLS through `private.can_read_channel` decides every row, so removal stops delivery at once. The stream resumes from Last-Event-ID after a reconnect and reads with a 5-second overlap, deduplicated, so nothing committed late is missed. Other conversations send only their ids (the sidebar reloads), never their text.
  - **The Slice 1 composer is a plain textarea** (Enter sends, Shift+Enter breaks, ↑ edits). Slice 2 brings Tiptap with formatting; messages are stored as the same ProseMirror JSON either way.
  - **The list is a `column-reverse` scroller, not `react-virtuoso`.** It opens at the newest message and holds its place while older pages load above, with no measuring. Virtualize if the 10,000-message timing test shows a need.
  - **Open channel lives in a record's Actions menu** (clients and matters alike). The client header's six quick actions already fill its row. `/messages/for/<client|matter>/<id>` finds the channel and goes there.
  - **The Messages rail has Home only in Slice 1.** DMs, Activity and Later join it with their views, never shown before they work.
  - **Presence shows on direct-message rows** in the sidebar: a filled dot when active, a hollow one when away.

### Task 1: Channels, members and messages in the database

**Files:**

- Create: `supabase/migrations/<version>_messages_core.sql`, `packages/db/test/messages.test.ts`
- Modify: `packages/db/test/team.test.ts` (a member's channel seats leave with them; their messages stay). The repo has no generated `database.types.ts`: the app reads through `packages/db/src/repo/*` over `asMember`, so there is nothing to regenerate.

**Interfaces:**

- Produces enums `channel_kind` (general, client, matter, open, private, dm, group\_dm), `message_kind` (message, joined, left, topic, renamed, archived, unarchived) and `author_kind` (member, spector, system).
- Produces tables `channels`, `channel_members`, `channel_messages`, `message_edits`, `message_mentions` as in Data, with the triggers that open, name and archive record channels and keep #firm-general's members.
- Produces `private.can_read_channel(uuid) returns boolean`, `private.can_post(uuid) returns boolean`, `public.message_post(channel_id uuid, body jsonb, body_text text, client_msg_id uuid) returns channel_messages`, `public.message_edit(message_id uuid, body jsonb, body_text text) returns channel_messages`, `public.message_delete(message_id uuid) returns void`, `public.channel_mark_read(channel_id uuid, message_id uuid) returns void`.
- Produces view `channel_sidebar` (security invoker): `channel_id, kind, name, topic, client_id, matter_id, is_private, unread_count, mention_count, last_message_at, last_read_message_id, dm_members`.

* [ ] **Step 1: Write the failing tests** in `packages/db/test/messages.test.ts`, on the Hale & Ortiz fixture:
  - `every firm has #firm-general with all its members, and a new member joins it`
  - `creating a client or a matter opens its channel with its attorneys as members, and every existing client and matter has one`
  - `a taken channel name gets the matter number`
  - `closing a matter archives its channel and reopening unarchives it; an archived channel refuses new messages`
  - `members read the firm's public channels, and another firm reads none`
  - `private channels and direct messages are readable by their members only, through tables and views alike`
  - `message_post writes as the caller, records mentions from the body, and returns the same message for a repeated client_msg_id`
  - `message_post refuses another firm's channel, a private channel the caller isn't in, and text over 40,000 characters`
  - `editing keeps every earlier version, which nobody can change or delete; only the author edits`
  - `deleting keeps the row with deleted_at and no visible text, and only the author, owners and admins may do it`
  - `channel_sidebar counts unread messages after the read marker, never the viewer's own, and mentions separately`
  - `the read marker only moves forward`
* [ ] **Step 2: Run** `pnpm --filter @spector/db test -- messages` and see them fail.
* [ ] **Step 3: Write the migration.** Every policy calls `private.can_read_channel`. Mentions come from the body's mention nodes (`jsonb_path_query`), never from a list the browser sends.
* [ ] **Step 4: Run** the tests green, then the whole `@spector/db` suite (its grants, index and workspace-key checks cover every new table and function).
* [ ] **Step 5: Commit** `feat(db): channels, members and messages`.

### Task 2: The firm's conversations in the seed

The app and its e2e tests run on the built-in local database (PGlite, Marrow & Lisle LLP: Dana Okafor, Sam Reyes and Priya Natarajan), so the conversations go into the local seed beside the agreements and calendar seeds. The Supabase-stack seed (Hale & Ortiz) gets its conversations when that stack is next used for a demo.

**Files:**

- Create: `packages/db/src/seed-messages.ts`, `packages/db/test/seed-messages.test.ts`
- Modify: `packages/db/src/seed.ts` (one call to `seedLocalMessages`), `packages/db/src/index.ts` (export `SEED_CHANNELS`)

**Interfaces:**

- Produces `localConversations(now: Date)`, every time relative to `now`, and `seedLocalMessages(db, now?)`, which writes what `message_post`, `message_edit` and `message_delete` would, once.
- The wireframe's story in #bellhaven-contract-dispute: Sam says Bellhaven's counsel sent their markup; Dana will read it tonight; Sam is fine on 2.3 and asks @Priya to take 5.1; Priya is on it. Dana ends with 2 unread messages there and an unread mention from Priya in their direct message.
- Two weeks of #firm-general; #bellhaven-marine-supply-inc; the walled #ridgeway-acquisition-review (Priya is off the wall); direct messages Dana with Sam and with Priya; a group message of all three; and an archived open channel, #holiday-party-<year>.
- Edge cases in the history: an edited message, a deleted one, accents (José Álvarez), a message of only emoji, a 2,000-character message, and a link with parentheses, all on example.com.
- **The 10,000-message channel is not in this seed:** every test that opens a local database runs it. Task 5's speed test seeds its own long channel. The message trigger that keeps `last_message_at` runs once per statement, so that bulk insert stays fast.

* [x] **Step 1: Write the failing tests:** the same conversations for the same time; only example.com links and addresses; Dana's unread counts as described; Priya never sees the walled channel or Dana's direct message with Sam; the edit and the delete keep their history; a second run adds nothing.
* [x] **Step 2–4:** implemented and green with the other local seed tests.
* [x] **Step 5: Commit** `feat(seed): the firm's conversations`.

### Task 3: Grouping, unread, merging, names and times (pure)

**Files:**

- Create: `packages/core/src/messages/group.ts`, `unread.ts`, `merge.ts`, `names.ts`, `body.ts`, `index.ts`, each with a `.test.ts`
- Modify: `packages/core/package.json` (a `./messages` subpath export, as `./docs` and `./agreements` have, so names like `dayKey` don't clash with the root's)
- Also: `time.ts` (`messageTime`, `messageDay`, `dividerLabel`, `messageFullTime`, `dayKey`), `unreadCount`, `textBody`, and `MessageRow.pending` (`sending` or `failed`, only on the sender's own row): a row still sending never replaces the stored one.

**Interfaces:**

- `interface MessageRow { id; channelId; authorId; authorKind; kind; body; bodyText; clientMsgId; createdAt; editedAt; deletedAt }` (times as ISO strings).
- `groupMessages(rows, { timeZone, now }): ListItem[]`, where an item is a divider (`"Today"`, `"Yesterday"`, `"Monday, December 7th"`, with the year when it isn't this year) or a message with `startsGroup` (same author within 5 minutes continues a group; dividers and system lines break it).
- `newLinePosition(rows, lastReadId, me): string | null` (the first unread message not written by me).
- `mergeMessages(held, incoming): MessageRow[]`: one row per id and per author's `clientMsgId`, the newest edit wins, sorted by `createdAt` then `id`.
- `channelName(input): string | null` (lower case, spaces to hyphens, only letters, digits, hyphens and underscores, at most 80 characters) and `recordChannelName(title, matterNumber, taken): string`.
- `messageTime(at, timeZone)` ("4:10 PM") and `messageFullTime(at, timeZone)` ("Monday, December 7th at 4:10:23 PM").
- `MESSAGE_LIMIT = 40_000`, `bodyText(body)` and `isValidBody(body)`, which accepts only the Slice 1 schema (doc, paragraph, hard break, text, mention) and refuses anything else.

* [ ] **Step 1: Write the failing tests:** a message at 2026-12-08T04:30Z is under Monday, December 7th in New York; a 6-minute gap starts a new group; a message arriving twice, or live before its insert returns, is kept once; an edit replaces the text without moving the row; `channelName("Smith v. Jones (NY)")` is `smith-v-jones-ny`; a taken `vendor-nda` becomes `vendor-nda-1001-014`; a body with a `<script>` text node is valid text, and a body with an unknown node type is refused.
* [ ] **Step 2: Run** `pnpm --filter @spector/core test -- messages` and see them fail.
* [ ] **Step 3: Implement.** Reuse `relativeTime`'s time-zone handling from `@spector/core/crm`.
* [ ] **Step 4: Run** the tests green.
* [ ] **Step 5: Commit** `feat(core): message grouping, unread, merging, channel names and times`.

### Task 4: The Messages frame

**Files:**

- Create: `apps/web/src/app/(app)/messages/layout.tsx`, `apps/web/src/app/(app)/messages/[channel]/page.tsx`, `apps/web/src/components/messages/messages-rail.tsx`, `sidebar.tsx`, `channel-header.tsx`, `channel-intro.tsx`, `apps/web/src/server/messages/sidebar.ts`, `channel.ts`, `apps/web/e2e/messages-frame.spec.ts`
- Modify: `apps/web/src/app/(app)/messages/page.tsx` (replace the placeholder: go to the last channel or #firm-general), `components/shell/rail.tsx` (icons only under `/messages`), `components/crm/client-record.tsx` and `matter-record.tsx` (an Open channel action), each a few added lines

**Interfaces:**

- Consumes `channel_sidebar` and `channels` through supabase-js on the server; the layout's frame is static and the sidebar streams inside `<Suspense>` with a skeleton of rows.
- The header shows the channel's name and topic, the record chip (opens the client or matter in the preview panel), and member faces with the count. A channel's history starts with its intro: who created it and when, what it's for, and Add people (wired in Slice 4).
- Unread channels are bold with a mention badge; the open channel is marked. Alt+↑ and Alt+↓ move between channels, Alt+Shift+↑ and Alt+Shift+↓ between unread ones.

* [ ] **Step 1: Write the failing e2e tests** in `messages-frame.spec.ts`:
  - `Messages opens on #firm-general with the composer focused, for Rachel and for an empty firm`
  - `the sidebar lists channels A to Z and direct messages by latest, with unread channels bold and mentions counted`
  - `a matter's Open channel lands on its channel, and the header chip opens the matter in the preview`
  - `Alt+Down and Alt+Shift+Down move between channels and between unread channels`
  - `the frame has no axe violations`
* [ ] **Step 2: Run** `pnpm --filter @spector/web e2e messages-frame` and see them fail.
* [ ] **Step 3: Implement.** Read the Next guides on layouts and cache components first.
* [ ] **Step 4: Run** the tests green, plus lint and typecheck.
* [ ] **Step 5: Commit** `feat(messages): the frame, sidebar and channel header`.

### Task 5: The message list

**Files:**

- Create: `apps/web/src/components/messages/message-list.tsx`, `message.tsx`, `message-body.tsx`, `date-divider.tsx`, `unread-banner.tsx`, `apps/web/src/server/messages/history.ts`, `apps/web/e2e/messages-history.spec.ts`
- Modify: `apps/web/package.json` (`react-virtuoso`)

**Interfaces:**

- Consumes `groupMessages`, `newLinePosition` and `bodyText` from core, and `history.ts`'s `messagesBefore(channelId, beforeId, 50)`.
- A reversed virtual list that opens at the newest message and holds its place while older pages load. Date dividers stick to the top while scrolling. A grouped message shows its time on hover; hovering a time shows the full date. "(edited)" after edited text; "This message was deleted." in place of deleted text.
- The New line (a rule labeled New, in the attention color) above the first unread message; when it's out of view, a banner reads "5 new messages since 4:10 PM" with Jump to unread and Mark as read. Esc marks the channel read; settling at the bottom marks it read.
- `message-body.tsx` draws text, line breaks, mentions as chips and `http(s)` links (new tab, `noopener noreferrer`). It never sets HTML.

* [ ] **Step 1: Write the failing e2e tests:**
  - `history opens at the newest message and loads older pages while scrolling up without jumping`
  - `the 10,000-message channel shows its first screenful within 300 ms`
  - `the New line sits above the first unread message, and Esc marks the channel read`
  - `a deleted message shows the deleted line and an edited one shows (edited)`
  - `a message containing a script tag shows the tag as text`
* [ ] **Step 2: Run** them and see them fail.
* [ ] **Step 3: Implement.**
* [ ] **Step 4: Run** them green.
* [ ] **Step 5: Commit** `feat(messages): the message list`.

### Task 6: Post, edit and delete

**Files:**

- Create: `apps/web/src/components/messages/composer.tsx`, `message-menu.tsx`, `apps/web/src/server/messages/actions.ts` (server actions over the Task 1 functions), `apps/web/e2e/messages-post.spec.ts`
- Modify: `apps/web/package.json` (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit` at `^3.35.2`, as `spector-docs` uses)

**Interfaces:**

- Enter sends; Shift+Enter starts a new line. A sent message appears at once with its `client_msg_id`; after 2 seconds without an answer it says Sending; a failure leaves it in place as Not sent, with Retry and Delete.
- ↑ in an empty composer edits your last message in place: Enter saves, Esc cancels. A small hover menu holds Edit and Delete until Slice 2's full toolbar.
- Delete asks first ("Delete message? A record of it stays with the firm."), then leaves the deleted line.
- A counter appears at 39,000 characters; past 40,000 Send is off and the field says "Messages can be up to 40,000 characters."

* [ ] **Step 1: Write the failing e2e tests:**
  - `Enter sends and Shift+Enter starts a new line`
  - `a double Enter or a retried send creates one message`
  - `Up edits the last message in place, and Esc cancels`
  - `deleting asks first, then leaves the deleted line`
  - `a send that fails offline stays in place with Retry and Delete, and Retry sends it once`
  - `a draft survives switching channels`
* [ ] **Step 2: Run** them and see them fail.
* [ ] **Step 3: Implement.**
* [ ] **Step 4: Run** them green.
* [ ] **Step 5: Commit** `feat(messages): post, edit and delete`.

### Task 7: Live delivery, typing and presence

**Files:**

- Create: `supabase/migrations/<version>_messages_realtime.sql`, `apps/web/src/components/messages/use-live-channel.ts`, `use-live-sidebar.ts`, `use-presence.ts`, `typing-line.tsx`, `apps/web/e2e/messages-support.ts`, `messages-live.spec.ts`
- Modify: `apps/web/e2e/auth.setup.ts` and the `AUTH_STATE` list in `support.ts` (save Priya's and Daniel's sessions beside Rachel's: a few added lines)

**Interfaces:**

- The migration adds the publication and the `realtime.messages` policies, guarded so PGlite skips them.
- The open channel takes inserts and updates live through `mergeMessages`; the sidebar's counts update from the firm's new messages. Typing is broadcast at most every 3 seconds while someone types and clears after 5 seconds idle or on send: "Priya is typing…", then "Priya and Marcus are typing…", then "Several people are typing…". Presence shows a filled dot when active and a hollow one when away.
- On reconnect: fetch everything after the newest held message, then reload the sidebar.

* [ ] **Step 1: Write the failing e2e tests,** each with two or three browser contexts:
  - `a message Priya sends appears in Rachel's open channel within a second, and bolds the channel when Rachel is elsewhere`
  - `an edit and a delete reach the other browser in place`
  - `typing shows under the composer and clears on send`
  - `Priya shows active when her app is open and away when her tab is hidden`
  - `after going offline and back, missed messages appear once and in order`
  - `Daniel, who isn't in a private channel, never receives its messages or its typing`
* [ ] **Step 2: Run** them and see them fail.
* [ ] **Step 3: Implement.**
* [ ] **Step 4: Run** them green, then the slice's full gates, full e2e and screenshot review against Slack.
* [ ] **Step 5: Commit** `feat(messages): live delivery, typing and presence`, then the review and the slice report.

## Slice 2: the composer and the message

**What it covers.** The composer gains Slack's toolbar and keys: Bold ⌘B, Italic ⌘I, Strikethrough ⌘⇧X, Link ⌘⇧U, Numbered list ⌘⇧7, Bulleted list ⌘⇧8, Quote ⌘⇧9, Code ⌘⇧C, Code block ⌘⌥⇧C, plus markdown as you type (`*bold*`, `_italic_`, `~strike~`, backticks, `>`, ` -  `, ` 1.  `). The body schema and `isValidBody` grow to match. Autocomplete for @ people, @here and @channel (a confirm when it would notify more than 10 people), # channels, : emoji after two letters, and record chips from the composer's shared picker. The emoji picker: recent first, categories, search, skin tone. Files by drag, paste or ⌘U with progress; images inline with a full-size view; PDFs in the preview panel; the Files tab. Drafts stored per conversation, and Drafts & sent with Drafts, Scheduled and Sent. Schedule from Send's menu (Tomorrow at 9:00 AM, Next Monday at 9:00 AM, Custom), delivered by `message_send_scheduled()` each minute through `pg_cron` (PGlite tests call it directly). Reactions: three quick ones from your recent emoji, the picker, counts, who reacted on hover, and `+:emoji:` to react to the last message. The full hover toolbar. Copy link (`/messages/<channel>?m=<message>` opens with the message highlighted). Pins and the Pins tab; set the topic from the header. Links to Spector records unfold through `record_preview(url)`, which returns nothing unless the viewer may open the record.

### Calls made for this slice

- **The composer is a plain text field with Slack's markup, not Tiptap.** You type `*bold*` and see `*bold*` until it's sent, as in Slack with its formatting preview off. The toolbar and the keys write the same marks around what's selected. It keeps the browser's own typing, spelling and phone keyboards, and a draft is simply its text. It cost two things until Slice 7: ⌘Z didn't undo a toolbar mark or a completion, and only a pasted address was a link.
- **The browser sends what was typed; the server makes the message.** An action takes the text and the people picked for its mentions, and `composeMessage` in `@spector/core/messages` turns them into the stored body, so no page can post a body of its own making. Sends, edits and scheduled messages all go this way. What the marks can't be read as stays as it was typed: `file_name_v2`, `5 * 3 * 2`, `____________`.
- **Two people by one name** are typed with their emails and shown by their names, when a message is edited too (since Slice 7).
- **Emoji are a set kept in core** (`emoji.ts`): the ones people use at work, by Slack's shortcodes, not all of `emojibase-data`. A reaction takes one of the same set.
- **Record cards come from links.** Paste a client's or matter's address and it unfolds for each reader who may open the record, and stays a plain link for the others. It goes by the address's path, whatever its host, so links from the preview and the live site both work. Slice 7 adds records named with @.
- **Files:** up to ten on a message and 50 MB each, uploaded as soon as they're added, so Send waits for them. The database picks the storage path. The server signs each upload and each read after checking the conversation as the person asking. A link to read a file lasts 5 minutes, so one opened just before a delete works that long after it. A deleted message's files leave the screen and stay with the firm. A file you take off before sending is removed; one left behind goes a week later, the next time you attach something. PDFs open in a new tab, not in the preview panel.
- **Scheduled messages** go out as their author, through the same checks as any send, each minute on hosted (`pg_cron`), and also while you have Messages open. If the conversation has closed to you by then, the refusal shows in Drafts & sent. A message with files can't be scheduled yet.
- **@here and @channel ask first** when they'd reach more than 10 people, for a send and for a scheduled message.
- **The message list is one Tab stop.** The arrow keys go from message to message, and Tab from a message goes to its tools.
- **Before the migration has run** (a deploy is live a few minutes ahead of it), Messages works as it did in Slice 1. Drafts, reactions, files and pins appear once it has. Slice 3 took this check out: the migration had run by then.

### Tasks

- [x] **Task 1, the words (pure).** `packages/core/src/messages/`: `markup.ts` (`composeMessage`, `toMarkup`, `wrapSelection`, `prefixLines`, `wideMention`), `emoji.ts`, `links.ts` (links and records' addresses), `schedule.ts` (the offered times, in the firm's time zone), `reactions.ts`, and `body.ts` for the larger body. A message that can't be read as markup is kept as text; reading takes no longer than its length allows.
- [x] **Task 2, the database.** `20261224012430_messages_composer.sql`: `message_reactions`, `message_pins`, `message_drafts`, `scheduled_messages` and `message_files`, the topic, and the functions that write them. Every read goes through `private.can_read_channel`. A reaction or a pin moves its message's `changed_at`, so open conversations redraw it with no second feed. Tests: `packages/db/test/messages-composer.test.ts`.
- [x] **Task 3, the server.** `server/messages/actions.ts`, `panels.ts` (the composer's people and channels, Files, Pins, Drafts & sent) and `rows.ts`; file storage in `lib/message-file-storage.ts`, with the files read at `/api/messages/files/<id>`.
- [x] **Task 4, the composer.** `components/messages/composer.tsx`, `uploads.ts`, `drafts.ts`, `emoji-picker.tsx`.
- [x] **Task 5, the message.** Its tools, reactions, files, pin and copied link in `conversation.tsx`, `message-body.tsx`, `message-files.tsx` and `record-previews.tsx`; the Files and Pins tabs; the topic in the header; Drafts & sent.
- [x] **Task 6, in the browser.** `e2e/messages-composer.spec.ts`, with two people where it matters and as Priya, who is walled off from a matter: its copied link and its card show her nothing.

## Slice 3: threads, direct messages and Activity

**What it covers.** Reply in a thread, in the right panel (⌘.), and also send the reply to the channel; "3 replies" with up to three faces under the first message; follow and unfollow. The Threads view (⌘⇧T) with each followed thread's new replies in place. New message (⌘N) with a To field: one person opens a direct message, two to eight a group, yourself a note. The DMs view (⌘⇧K). A status with an emoji, text and a time to clear it, and Set yourself as away. The profile card with the person's open matters. Activity (⌘⇧M): Mentions, Threads, Reactions and Reminders, with Unreads only. Mark unread from any message onward (Alt+click). Later: save a message, a reminder, and In progress, Archived and Completed. Create or link a task from a message, and tell the thread about it.

### Calls made for this slice

- **A reply is a message with a parent,** in the parent's conversation, so the one access check decides it like any other. A reply to a reply joins the same thread. A reply that wasn't also sent to the channel never touches the channel's list, order, unread count or read marker.
- **Who follows a thread:** whoever wrote its first message, replies in it or is mentioned in it. In a direct message, everyone in it, because everything said there is said to them. Turning notifications off holds until you reply again.
- **@here and @channel notify no one from a thread,** as in Slack, unless the reply is also sent to the channel. The composer doesn't offer them there.
- **Opening a thread doesn't change the address.** A copied link to a reply (`?m=`) opens its thread with the reply marked, and Threads and Drafts & sent lead to a thread with `?thread=`. Next keeps the last few conversations as they were, so Back finds the thread still open.
- **A thread opens beside the conversation** when there's room for both (46rem), and over it when there isn't. On a phone it covers the page.
- **⌘N and ⌘⇧T belong to Chrome in an ordinary tab** (a new window, the last closed tab), and no page can take them. They work where the browser lets them through, and each view has a button. A view opened by its keys takes the keyboard, so Tab goes on from there. ⌘. and ⌘⇧K are taken from the app's shell on Messages' pages only: ⌘. works the thread, and the record preview when there's no thread.
- **Activity is read, not stored.** Mentions, replies, reactions and reminders are what's in the tables, asked for as the person looking, so nothing outlives someone's access. Something is unread when it's newer than your last look at Activity and you haven't read it where it was said. Being added to a channel joined them in Slice 4.
- **A reminder has no job behind it.** It's due once its time passes. Activity and Later show it within ten seconds, and you get a desktop notification if you've allowed them, which Spector asks about when you set your first one. Until Slice 4 that needed Messages open; now any page of Spector will do.
- **The DMs badge counts unread messages.** A direct message's own row showed a number only when it mentioned you, as a channel's does; since Slice 4 it counts every unread one, as in Slack.
- **The profile card has no local time.** The firm has one time zone, so everyone's would be the same.
- **An empty direct message shows only to whoever opened it,** until something is said in it.
- **A direct message is always with the people it was opened with** (`channels.dm_key`). When one of them leaves the firm it keeps their name, or says "Former member", so it never looks like a note to yourself.
- **Mark unread is for channels you're in.** Someone who only reads a channel has no read marker there, so they're told to post in it to join. Answering in a conversation you marked unread reads it again.
- **What you left in a thread is safe from what you type next.** If you start typing before the thread has loaded, the draft it had goes first and yours after it, and nothing is saved over it meanwhile. Files stay on a reply when its thread is closed, and go on uploading.
- **A task from a message** goes on the channel's client or matter, or on none in a channel without one. Direct messages never make tasks: they're tied to nothing. The task keeps the message, the version of it you were looking at, and who linked it. If the message was edited meanwhile, you're asked to read it again. Its owner has to be able to open the matter. A title the message or the matter already has as an open task is pointed out before a second one is made.
- **Telling the thread** posts "Linked a task to this message." and nothing of the task itself. The card under it is drawn for each reader from the task as it is now, and only for people who may open it. If anyone who reads the channel couldn't open the task, nothing is posted; the task stays.
- **Before the migration has run,** Messages works as it did in Slice 2, and the new views say there's nothing there yet (`threadsReady` in `server/messages/rows.ts`).

### Tasks

- [x] **Task 1, the database.** `20261224012530_messages_threads.sql`: replies and their counts on `channel_messages`, `thread_follows`, `message_drafts` for threads, `channel_open_dm`, `member_status`, `saved_messages`, `message_prefs`, `message_tasks`, and what changes in posting, deleting, read markers and the sidebar view. Tests: `packages/db/test/messages-threads.test.ts`.
- [x] **Task 2, the words (pure).** `packages/core/src/messages/`: which messages a list shows, a thread's line ("3 replies", "Last reply 1 hour ago"), and reminder and status times on the firm's clocks.
- [x] **Task 3, the server.** `server/messages/`: `threads.ts`, `activity.ts`, `later.ts`, `people.ts` and `tasks.ts` read; `thread-actions.ts`, `people-actions.ts` and `task-actions.ts` write. The live stream carries replies, reactions to you, due reminders, statuses and a linked task's changes. Tests: `server/messages/threads.test.ts`, first on the database as it is before the migration.
- [x] **Task 4, the message and the thread.** `message.tsx`, what a list of messages does (`messages-provider.tsx`, `use-messages.ts`), `conversation.tsx`, and `thread.tsx`, which the panel and the Threads view share.
- [x] **Task 5, the views.** `threads-screen.tsx`, `direct-screen.tsx`, `activity-screen.tsx`, `later-screen.tsx`, `new-message.tsx`, `person-card.tsx`, `status-dialog.tsx` and `messages-rail.tsx`.
- [x] **Task 6, tasks from messages.** `task-dialog.tsx`, and the task's card under its message.
- [x] **Task 7, in the browser.** `e2e/messages-threads.spec.ts` and `messages-views.spec.ts`, with two people where it matters, by keyboard alone, on a phone's width, and as Priya, who is walled off from a matter.

## Slice 5: search, history and holds

**What it covers.** Search from the header or ⌘G, with suggestions as you type and Slack's modifiers: Messages, Files, Channels and People, by Most relevant or Newest, each result opening where it was said. "(edited)" opens a message's earlier versions. A firm can delete messages after a time it sets for each kind of conversation, and put a matter on legal hold, which keeps everything in its channel. An owner or admin can export a matter's channel. What you write offline goes out when you're back. Messages works on a phone.

### Calls made for this slice

- **The words in the box are the whole search.** `in:#vendor-nda from:"Rachel Torres" has:file` is what the menus write for you, so a search is an address (`/messages/search?q=`) you can copy, change and come back to. `parseSearch` in core reads it, and what it can't read is searched for as a word.
- **A search looks only where you can.** `message_search` starts from the conversations open to the caller, answers with ids, and each result is read again as them before it's drawn. A private channel or a direct message you aren't in adds nothing, not even to the count.
- **How words match.** From the start of a word, without case or accents, every word required; "agreements" finds "agreement"; `"net 30 days"` finds the phrase; `-draft` leaves out. Most relevant weighs how well it matches against how old it is. Deleted messages, and what an edited message used to say, are never found.
- **`before:` and `after:` leave out the day they name,** as in Slack; `on:` and `during:` are that day, week, month or year on the firm's clocks. `to:` is what was said to someone: in a direct message with them, or mentioning them.
- **Earlier versions are for the message's author and the firm's owners and admins,** as in the database since Slice 1. Everyone else sees "(edited)" as before.
- **Messages are kept forever until an owner or admin says otherwise,** in Settings, Messages, for each of four kinds: client and matter channels, public channels, private channels, direct messages. A limit starts deleting a day after it's set, and the page says how many messages it would take, so a mistake can be undone. A thread goes as a whole, once its last reply is old enough. The files go too. Anyone in a conversation can see its limit at the top of its history. Everyone in the firm can read these settings; owners and admins change them.
- **Deleting runs every ten minutes,** by pg_cron on the hosted database (`message_sweep`). Only the app can reach the files, so an open Messages page asks for the same sweep, at most once in ten minutes, and then takes the files of what's gone out of storage (`upkeep.ts`, from the list in `message_file_removals`).
- **A legal hold is on a matter, and covers its channel.** Nothing in it can be deleted, by a person or by a limit, and the matter can't be deleted either. Editing stays, because every earlier version is kept. It doesn't cover direct messages, documents or email, and the dialog says so. Owners and admins place and release it, only on a matter they can open: walls hold for them too. After a release the limit waits a day before it deletes there again, so a hold released by mistake can be put back.
- **An export is the matter's whole channel as a ZIP:** a transcript to read, the same as data, the files, and a list of them with their checksums. It holds edits and deletions with who made them and when. Unsent drafts and scheduled messages aren't in it. Each export is in the audit log.
- **Unsent messages wait in this browser, for this person, until they're sent or deleted.** They outlive the tab now (local storage, which holds text well; a file needs the connection anyway), go out one at a time in the order they were written, and are cleared by signing out. Each is kept under a name of its own, so two tabs never write over each other's. One the server refuses says why and doesn't hold up the rest. One that has waited for more than a day isn't sent by itself: what was right to say then may not be now, so its author presses Retry or deletes it. While Spector is away they wait however long that takes; only one that Spector keeps breaking on is given up on.
- **Drafts & sent lists what wasn't sent,** with why, Retry and Delete, also when its conversation has closed to its author since: then its whole text is there to copy. The sidebar marks Drafts & sent while there is one. Signing out from the shell asks first, because it deletes them, and clears this browser only once you're signed out.
- **They go out from any page of Spector,** not only from Messages (`waiting-messages.tsx`, in the shell). A band over Messages says why nothing goes out (offline, Spector doesn't answer, signed out), and a conversation with a message that wasn't sent is marked in the sidebar. Offline, a link says it opens once you're back and the page stays, where the browser would have put its own error page.
- **Sending has a route of its own** (`/api/messages/post`). A page runs its server actions one after another, and a page left open over a deploy can no longer find them, so a send could wait behind something else or never arrive. The route answers for one message, can be given up on, and outlives a closing tab.
- **On a phone, Messages is one thing at a time:** the list, or a conversation with a way back to it. Home, DMs, Activity and You are tabs at the bottom of the lists; Later is a row in Home. Home is the sidebar with a page of its own, `/messages/home`. `/messages` goes there when the browser says it's a phone's, and to your last conversation otherwise.
- **Back on a phone goes to the list you came from, as you left it,** and to Home from a link. A thread, the search box and what a held message can do cover the page there, so each is a step the phone's own Back closes (`useStep` in `phone.tsx`). A page opened from one of them takes its step. On any screen, a list you come back to has its tab, its filter and its place as you left them (`left.ts`).
- **With a finger, Enter starts a line and Send sends,** because a phone's keyboard has no Shift+Enter. Holding a message opens what can be done with it. A conversation doesn't take the keyboard as it opens, and the formatting buttons show while you write.
- **Before the migration has run,** search says it isn't ready yet, no limit or hold shows, and everything else works as in Slice 3 (`recordsReady` in `server/messages/rows.ts`).

### Tasks

- [x] **Task 1, the words (pure).** `packages/core/src/messages/search.ts`: `parseSearch`, `searchText` (back to text), `searchQuery` (for Postgres), `searchTimes`, `matchRanges` and `excerpt`, `suggestSearch`; `retention.ts`: the kinds, and their limits in words.
- [x] **Task 2, the database.** `20261224012830_messages_search_holds.sql`: `message_search`, for messages and files; `retention_rules`, `message_set_retention`, `message_retention_preview` and `message_sweep`; `matter_holds`, `matter_place_hold` and `matter_release_hold`, with what they block; `message_file_removals`; `message_export_files`. Tests: `packages/db/test/messages-search.test.ts` and `messages-retention.test.ts`.
- [x] **Task 3, the server.** `server/messages/`: `search.ts`, `versions.ts`, `retention.ts`, `holds.ts`, `export.ts`, `transcript.ts` and `upkeep.ts`; the export's route and the one that sends. Tests: `server/messages/search.test.ts` and `records.test.ts`.
- [x] **Task 4, search on screen.** `search-box.tsx`, `search-screen.tsx` and `/messages/search`.
- [x] **Task 5, earlier versions, limits, holds and exports on screen.** `versions-dialog.tsx`, `legal-hold.tsx`, `export-dialog.tsx`, `records-settings.tsx` (Settings, Messages), and the matter record's Actions (with M1).
- [x] **Task 6, offline.** `outbox.ts` as one queue for the whole of Messages, `connection.tsx` for the band and the links, and `waiting-messages.tsx` for the rest of Spector.
- [x] **Task 7, on a phone.** `phone.tsx` and `/messages/home`: the bottom tabs, Home and the way back; and the sheet a held message opens, in `message-actions.tsx`.
- [x] **Task 8, in the browser.** `e2e/messages-search.spec.ts`, `messages-records.spec.ts` and `messages-phone.spec.ts`; the offline tests join `messages-post.spec.ts`.

## Slice 4: channels and the sidebar

**What it covers.** Create a channel, find one, join and leave it; its details (About, Members, Settings) on the right, with who manages it, its name, and archiving. The sidebar as you arrange it: your own sections, Unreads only, a menu on every row, and All unreads. When Spector notifies you, for each conversation and as a whole, on a schedule, with desktop notifications. Preferences, seven commands typed in the composer, and ⌘K for conversations and people.

### Calls made for this slice

- **Anyone in the firm creates a channel,** public or private, and manages it. Managers, and the firm's owners and admins, rename it, archive it, remove people, choose who else manages it, and make a public channel private, which can't be undone. If the firm deletes messages in private channels sooner, the question says so, and it starts there a day later. A client's or a matter's channel is managed by owners and admins only, keeps its record's name and stays public to whoever may open the record. #firm-general can't be left, renamed, made private or archived.
- **A wall holds for owners and admins too:** they manage only what they can open, so nobody manages a private channel they aren't in.
- **A name is taken only by a channel you can see.** Saying more would tell someone that a private channel, or a walled matter, exists. Two public channels never share a name; a record's channel steps aside from every name, as before.
- **Anyone in a channel adds people to it.** To a client's or a matter's channel, only people who may open the record. Whoever joins a private channel reads all of it, and the dialog says so.
- **Being in a client's or a matter's channel follows access:** its lists show only people who can still open the record. Someone added to a matter's team is in its channel from then on.
- **Reading and posting in a public channel don't need joining,** as before. A bar over the composer says you aren't in it, with Join; posting joins you. Leaving a channel stops its threads for you. Leaving a private one asks first, because only someone in it can add you back; the last person in it is told that nobody can open it again.
- **A channel always has someone who can look after it.** When its last manager leaves, whoever has been in it longest takes over. A private channel nobody is left in is archived.
- **Removing someone takes effect everywhere at once,** the page they have open too.
- **Who joined, left or was added is said in the channel,** with who did it, and a run of them is one line ("Priya Shah and 2 others joined"). The line is what Activity reads for "Sam Ortiz added you to #vendor-nda".
- **The channel list is read a page at a time,** 50 by name, because every client and matter has a channel. It never says how many there are in all.
- **Details are a panel, one at a time with threads,** opened from the name, the faces or ⌘⇧I. On a phone it's a step, closed with Back.
- **Everything a row's menu does is in Details too,** for a keyboard without a menu key and for a finger. The menu opens with a right click, the row's own button, ⇧F10, or by holding a row on a phone.
- **Your sections come first, in your order;** Channels, Direct messages and Spector follow. In a section, conversations go by name or by latest message, one choice for all; direct messages you haven't put in a section of your own always have the latest first. A closed section still shows what's unread in it, as in Slack.
- **Muted is quiet, not hidden:** dimmed, never bold, never notified, and with a badge only when someone mentions you.
- **You're notified about direct messages, mentions and threads you follow,** until you choose all messages or nothing. A channel can differ from that. A message you've already read isn't notified, and nor is one in the conversation in front of you.
- **Pausing is for a time, or by a schedule on the firm's clocks.** Colleagues see that you're paused, and until when. In quiet hours you can say you're here, and then you're notified until the hours would have started again anyway. What comes meanwhile waits in the badges and isn't notified afterwards, except your own reminders, which are once the pause is over.
- **Desktop notifications come from any page of Spector,** in a browser where you allowed them, from one of its tabs at a time. That tab asks every 20 seconds, and at once when Messages is open in any of them. The server decides which (your levels, mute, pause, access and what you've read), so none is shown that you shouldn't see. A reminder that's due is one of them. You can leave out who wrote and what they said, for a screen others see. A click opens it in a tab that's on Messages, or in a new one, so it never takes away a page with something half-written on it.
- **What waits for you is unread direct messages, and mentions.** The app's rail shows the number on Messages, on every page of Spector. The browser tab's title has it too, where Messages is open.
- **Unreads holds still while you read it.** What you mark as read keeps its place, with Undo, until you leave; what comes meanwhile joins it. It's read as far as the page showed, and no further.
- **Slack's three choices for reading:** start at the newest message and mark it read (what Spector does), start where you left off, or start at the newest and leave what's unread for you to mark. An address can say where to open whichever you chose: `?m=` at a message, `?new=` at what's new since one (from Unreads), `?at=latest` at the end.
- **Shift+Esc marks everything read, with Undo.** It and Mark as read, in a conversation's menu, go as far as the page has shown: a message that comes while they're on their way stays new.
- **Preferences are Notifications, Sidebar, Mark as read and Accessibility only,** as the blueprint asks. Accessibility holds one choice: whether a screen reader says new messages as they come. Less motion follows the device's own setting, as everywhere in Spector.
- **Seven commands:** `/remind`, `/topic`, `/invite`, `/leave`, `/mute`, `/status` and `/dnd`. Only these words are commands. Lawyers begin lines with a slash ("/s/ Jane Doe"), so anything else is sent as it was typed. Their answers are shown to you alone. One typed in a thread, with a file on it or for later isn't done and isn't sent: the composer says why, and keeps it. `/remind` is a note to yourself with a reminder on it, so it's in Later like any other.
- **When two clients are merged,** the merged client's messages move into the kept client's channel, in the order they were said, with their threads, files, pins, reactions, saved items, drafts and scheduled messages (agreed with M6 on 2026-12-25, who build the merge in M1). A link to the old channel, or to a message in it, opens the kept one. If you were in both, your place is the earlier of the two, so nothing you haven't read counts as read.
- **A merge never opens what was said to someone who couldn't read it.** `private.merge_readers` (M1) says who opens each of the two clients, and who will open the one they make. A channel goes on only if all of those could read it before, or nothing was ever said in it. Otherwise it closes: archived, and private to the people who could read it, with a line that says why. When neither can go on, the client starts a new channel. A closed channel is still kept for as long as client channels are.
- **Clients merged before this slice:** whoever opens the client they went into could open their old channel too, and nobody wrote down who could before. The migration closes each one that has something in it, for the people in it.
- **⌘K finds conversations, colleagues and channels you could join** while Messages is open. On other pages it finds what it did.
- **Before the migration has run,** the sidebar, reading and posting work as in Slice 5, and what's new isn't offered (`channelsReady` in `server/messages/rows.ts`).

### Tasks

- [x] **Task 1, the words (pure).** `packages/core/src/messages/`: `lines.ts` (what a channel's own lines say, and runs of them as one), `sidebar.ts` (your sections, their order, what a closed one and Unreads only show), `quiet.ts` (whether someone is paused, and until when), `when.ts` ("tomorrow at 9", "in 20 minutes", "Jan 5 at 2pm") and `commands.ts`.
- [x] **Task 2, the database.** `messages_channels.sql`: names, `channel_create`, `channel_join`, `channel_leave`, `channel_add`, `channel_remove`, `channel_set_manager`, `channel_rename`, `channel_describe`, `channel_make_private`, `channel_archive`; `channel_prefs`, `sidebar_sections` and where each conversation is; preferences; pauses and schedules; marking everything read, and taking it back; client merges. Tests: `packages/db/test/messages-channels.test.ts` and `messages-sidebar.test.ts`.
- [x] **Task 3, the server.** `server/messages/`: `channels.ts` (the list, who's in one and who could be), `channel-actions.ts`, `sidebar.ts`, `sidebar-actions.ts`, `prefs.ts`, `unreads.ts`, `notices.ts` and its route. The live stream tells a page it closed to its reader. Tests: `server/messages/channels.test.ts`.
- [x] **Task 4, channels on screen.** `create-channel.tsx`, `channels-screen.tsx` and `/messages/channels`, `channel-details.tsx`, `add-people.tsx`, `leave-channel.tsx` and `join-bar.tsx`; the intro's Add people.
- [x] **Task 5, the sidebar.** `sidebar.tsx` with `sidebar-rows.tsx` and `sidebar-menus.tsx`; `arranged.ts` (what you changed, at once and saved after) and `use-drag.ts`; `unreads-screen.tsx`, `files-screen.tsx` and `people-screen.tsx` with their pages; More (Files, Channels, People) and + on the rail.
- [x] **Task 6, being notified.** `preferences.tsx`, `when-dialog.tsx` (for any time that's asked for), `notices.ts` with `notifier.tsx` in the app's frame, `title-count.tsx`, and the rail's number (`waiting.ts`).
- [x] **Task 7, commands and ⌘K.** `use-commands.tsx`; `finder.ts` and `find-places.tsx` for the palette's conversations and people inside Messages; ⌘/ for the shortcut sheet.
- [x] **Task 8, in the browser.** `e2e/messages-channels.spec.ts`, `messages-sidebar.spec.ts` and `messages-notices.spec.ts`, with two people where it matters, by keyboard alone, on a phone's width, and as Priya, who is walled off from a matter.

## Slice 6: AI in Messages

Built on the pattern in [ai-slices.md](ai-slices.md), on recordings. Every switch is on for the live site since 2026-12-29, on the owner's word and with no live eval run.

### Calls made for this slice

- **Spector doesn't post by itself.** The blueprint has @Spector reply in the channel. AI proposes and a person accepts, so the answer is shown to the person who asked, marked "Only you can see this". **Share** posts it to the conversation as their own message that says the words are Spector's, with each point linked to its message. It's offered only where the answer was read from that same conversation, so whoever sees the post could already read all of it: not on Catch me up or a search's answer. If a message it read was edited or deleted before Share is pressed, it says so and offers to ask again. (Agreed with the AI owner.)
- **Of the messages, it reads those of the conversation it was asked in, and no others.** That holds for direct messages too: they're read only when it's asked inside them. Catch me up across channels and answers over a search leave direct messages out, and say so.
- **Ask reads the firm's records too** (owner, 2026-12-28): those of the client or matter the channel is about, and of any the question or the ones before it name, read as the person asking by the part every product shares (`firmRecords`, [ai-slices.md](ai-slices.md)). What was said comes first: a record is for what nobody said, and where the two disagree the answer says so and links both. Each point links to its records beside its messages. A client who declined AI use is left out, and the answer says which.
- **An answer that was given any of the firm's records stays with whoever asked,** whatever it links to, because not everyone in the conversation may be able to open them: Share isn't offered, and the card says why. Code decides that, not the model. Nor is it offered when the answer or the question has the name of a record picked in a message, or when it follows an answer that wasn't to share. In a channel about a client or a matter that is most answers. A thread's summary, Catch me up and answers from a search are about the messages, and are given no records.
- **Such an answer can be had from the messages alone.** "Answer from the messages only" on its card asks the same question again without the records, and without what was answered from records before it, so everyone in the conversation could check the answer and it can be shared. It isn't there where that answer couldn't be shared either: when the question names a record, or where the person can't post. If the messages don't say, the card offers to read the records too.
- **It can be asked where you can't post.** Whoever only views a matter, and anyone in an archived channel, reads why there's no message box, with a field to ask Spector under it (`no-composer.tsx`). Nothing is written in the conversation: no message, no typing notice, nothing marked read. The answer can be copied and not shared.
- **A conversation is numbered passages, one for each message** (`plainPassage`), with who said it and when, on the reader's clock. Deleted messages and lines such as "Sam joined" are left out. A record named with @ has the name the reader sees, or its kind when they may not open it. A file is its name: its content isn't read.
- **A point links to its messages.** The link is the message's own (`?m=`), so it opens in its thread. If the message was edited or deleted since, the answer says so.
- **How much is read.** A thread is read whole. A channel is read back from its newest message to a limit, and the answer says from when. Nothing is cut without saying so.
- **A client who declined AI use isn't read about.** In a channel filed to a client whose own answer to AI use is Declined (`clients.ai_consent`), or to one of their matters, nothing is read and the page says why. It's the AI owner's shared check (`server/ai/consent.ts`). In any other channel, a message with a chip for such a client, or for something of theirs, is left out with the replies to it, and the answer says how many were.
- **Nothing is marked read,** and no one is told that a question was asked.
- **Titles, owners and dates of action items are proposals.** An owner is someone in the firm who the message names, or empty. A date is worked out from when the message was posted, in the firm's time zone, and shown beside the words it came from. "Soon" stays empty.

### Tasks

| Task | Switch | Log names |
| --- | --- | --- |
| **1. Ask, and Summarize a thread** (6a) | `messages-read` | `messages_ask`, `messages_thread` |
| **2. Catch me up** (6b) | `messages-catch-up` | `messages_catch_up` |
| **3. Answers from a search** (6b) | `messages-search` | `messages_search` |
| **4. Action items** (6c) | `messages-tasks` | `messages_tasks` |
| **5. The Spector conversation inside Messages** (6c) | the chat's own | the chat's own |

- [x] **Task 1: Ask, and Summarize a thread.**
  - Brain: `features/messages/read.ts` (the conversation's block, `askConversation`, `summarizeThread`), its recordings and its cases. A thread's summary has three parts, each only when there is something for it: what was decided, what is still open and who has it, and what was said that matters to both.
  - Server: `server/messages/for-spector.ts` reads the thread or the channel as the person asking. `POST /api/messages/[channel]/spector`.
  - Page: @ offers Spector first. A message that starts with @Spector is a question: the composer says "Only you will see the answer", and Enter asks. Summarize is in a thread's header. The answer is a card above the composer, with Stop, Share, Copy and Dismiss.
  - Tests: what's kept and dropped; the route (switch off, signed out, a channel that isn't theirs, a direct message between others, a body that's wrong, nothing written); Share posts once; a planted instruction in a message; browser, axe and a phone.
- [x] **Task 2: Catch me up.** At the top of All unreads, and at the New line of a channel with more than a few new messages. Per conversation: what was decided, what was asked of you, and what changed, each linked. It reads what All unreads would show, and says how much it left out. As built: one call for up to 20 conversations and the latest 100 new messages of each (`features/messages/catch-up.ts`, `POST /api/messages/catch-up`). Each conversation's points may rest only on its own messages. Direct messages and a client who declined AI use are left out and counted, and nothing is marked read. What the person has said there since, in the threads of what's new too, is given with it, so something they've answered isn't told as asked of them.
- [x] **Task 3: Answers from a search.** On the Messages tab of search, **Answer from these messages** reads the messages found, as the search shows them to that person, and answers what was typed. Each point links to its message. A search with nothing found offers nothing. As built: the server runs the search again as the person asking and reads the 100 closest matches (`features/messages/search.ts`, `POST /api/messages/search-answer`). Each point says which conversation it came from. Direct messages and a client who declined AI use are left out and counted, and the answer says how many of the messages found were read. A search of filters alone has no words to answer, so it offers nothing.
- [x] **Task 4: Action items.** In a thread's and a channel's menu. Each is a line with its words, an owner and a date, and **Make task** opens the task dialog filled in; saving it is `makeTask`, which links it to the message. One that's already a task of that message is shown as that task. A deadline opens the event form instead, as Create an event does, because a lawyer sets a court date. As built: `features/messages/tasks.ts` and `POST /api/messages/[channel]/tasks`. The model gives what, who and the words for when. Code finds the one member by that name and the day the words come to, and what the messages don't say stays empty. A deadline's day is filled in on Calendar's form, and the lawyer saves it there. Nothing said in a private channel is copied into a task's title, and a title is left empty when its message names a record.
- [x] **Task 5: Spector in the sidebar opens inside Messages.** The entry has opened the main chat since Slice 1. It becomes `/messages/spector`, the same chat with Messages around it. As built: `/messages/spector` starts a new chat and lists the last five, and `/messages/spector/[chat]` opens one. They're the same chats as in the app's own list, read by the same loader (`components/chat/chat-screen.tsx`) and drawn by the same thread, so nothing about the chat is written twice. Where chat is off, the entry leads Home.

**Done when:** @Spector summarizes a 30-reply thread with each point linked to its message, on a recording, and the run is in the AI work log. Someone who isn't in a private channel gets nothing from any of the five.

## Slice 7: acceptance

**What it covers.** The acceptance list below as browser tests, and what came out of going through it: every row of the inventory beside Slack, each shortcut on the sheet, a day's work by keyboard alone, and Messages in a large firm. What was missing from the blueprint's Small list is built here: a record named with @, words that link, ⌘Z, an event from a message, and deletions in the firm's log.

### Calls made for this slice

- **A record named in a message is a chip that holds its kind and its id, and never its name.** @ offers people first, then clients, matters, documents and events by name, of those the writer may open. Each reader sees what the record is called now. Someone who may not open it reads "Matter not available", and "[matter]" where only a line of the message is shown: a reply's line, notifications, Drafts & sent, search and an export. A pasted link to a record still unfolds into a card.
- **A record that was picked never goes out by its name,** wherever in the message it is. Under an address it's the link's words, by the name each reader may see. In code and inside an address, where there are no chips, it goes by its kind. One that was deleted, or closed to its writer, between the pick and the send is a chip all the same: who may open it is asked when it's read. A name someone types out themselves stays as they typed it.
- **A topic and a status take no records.** Everyone reads those as they're typed, so @ doesn't offer clients, matters, documents or events in `/topic`, `/status` and `/invite`, and one picked before the command was typed is refused, with why.
- **A message that's new shows in the sidebar, wherever you are in its conversation.** Marking everything read goes as far as the sidebar's own reading, so what came since stays new.
- **A search finds a message by what its chips' records are called now,** for whoever may open them. To anyone else the chip says nothing, whether they look for the name or leave it out with a minus.
- **A client that was merged into another is that one** to a chip, to a link's card and to a search, for whoever may open it: its name, and where it leads. Restored, it's itself again.
- **Words link with ⌘⇧U or the toolbar,** and are written `[words](address)`. Only http and https addresses link.
- **The field holds its own text,** so ⌘Z takes back a run of typing, a toolbar mark, a completion or an emoji in one go. What's typed before the page is ready is kept, after the draft if there is one.
- **After you send, the keyboard goes back to what you just sent,** not to the message it was on before.
- **Deleting a message is in the firm's log** when the channel is one its client, matter or whole firm can read: who deleted whose, and where, never what it said. One in a private channel or a direct message is not, because the log's readers would learn that something was said there. Edits stay in the message's own history.
- **An event from a message goes on its channel's matter.** In a channel the whole firm can read, it goes on the one matter the message names. Otherwise it goes on none, and takes none of the message's words. The names of other records are left out of its title and a task's, which people who can't open those records may read.
- **What's read in one window clears in your others** within about three seconds.
- **Your own message can be marked unread too,** a note to yourself for instance, as in Slack. What you write is never new to you, so the message you marked is kept with what you set for the conversation (`channel_prefs.unread_from`), and counts until you've read past it. A reply of yours in a thread too: the thread is read when it's next opened.
- **What's marked unread in one window is unread in your others,** where the conversation may be open: the New line is there too, and what comes next doesn't read it.
- **⌘K finds archived channels,** a closed matter's among them, after the ones that are open.
- **Whether a conversation is open to you is asked once for each,** in the database, and not once for each message. At 1,000 clients, 2,000 matters and 211,000 messages the numbers on every page took 47 seconds and take 0.3; the sidebar took 16 and takes 0.3; Threads took 32 and takes 0.4; a search took 2 to 7 and takes 0.3 to 1.9.
- **The four checks behind every read of a matter or a client** (`live_cover`, `live_grant`, `can_read_matter`, `can_read_client`) are the same rules in plpgsql, whose plans are kept. Agreed with Clients, whose they are: a change to them there has to stay in plpgsql.
- **The names Messages offers are read once** for search, # and @ together, beside the page and not before it.
- **Before the migration has run,** Activity says it's on its way, the rail has no numbers, and a search finds no channel by its name. Everything else works as in Slice 4.

### Tasks

- [x] **Task 1, the words (pure).** `packages/core/src/messages/`: links around words and records as chips in `markup.ts`, `body.ts` and `links.ts`.
- [x] **Task 2, the database.** Five files, so that none holds one busy table while it waits for another: `messages_records.sql` (`message_records` and what fills it), `messages_marked_unread.sql`, `messages_sidebar.sql`, `messages_indexes.sql` and `messages_reading.sql` (`message_search`, `activity_found` and `message_badges`, each asking once for each conversation; `my_reads_mark`; the line in the firm's log). Then `access_checks_keep_their_plan.sql`. Tests: `packages/db/test/messages-records.test.ts` and `access-checks.test.ts`.
- [x] **Task 3, the server.** `server/messages/chips.ts` (records by name for the person reading), and what reads through it. Test: `chips.test.ts`.
- [x] **Task 4, typing.** `typing.tsx`: one field for the composer and the edit box, with the toolbar, completion, links and ⌘Z.
- [x] **Task 5, names and records on screen.** `names.tsx`, `record-previews.tsx`, and Create event in a message's menu.
- [ ] **Task 6, acceptance in the browser.** `e2e/messages-acceptance.spec.ts`, and the side-by-side review below.

### Side by side with Slack: the blueprint's Small list

| What it asks for | In Spector | Browser tests (`e2e/messages-…`) |
| --- | --- | --- |
| Unread state | Bold, with a number for mentions and direct messages; the New line; Jump to unread, which can also mark it read | `frame`, `history` |
| Grouping | What one person says within 5 minutes is under one name | `history` |
| Timestamps | The time beside the message you point at or are on; the full date on the time | `acceptance` |
| Edited | "(edited)", which opens what it said before, for its author, owners and admins | `history`, `records` |
| Date dividers | Today, Yesterday and dates, at the top while you scroll | `history` |
| Hover actions | Your three quick reactions, any other, reply in thread and save for later; the rest under More. From the keyboard too, and by holding on a phone | `composer`, `threads`, `phone` |
| Reactions | With counts, and who reacted when you point at one | `composer` |
| Composer | Enter sends, Shift+Enter starts a line, ↑ edits your last message, and each conversation and thread keeps its draft | `post`, `composer`, `threads` |
| Formatting | Bold, italic, strikethrough, links, lists, quotes and code, from the toolbar, by key or typed | `composer`, `acceptance` |
| Autocomplete | @ for people and for clients, matters, documents and events, which become chips; : for emoji; # for channels | `composer`, `acceptance` |
| Typing and presence | Who's typing, a dot for active or away, and a status with an emoji and when it ends | `live`, `views` |
| Link previews | A link to a client, matter, document, event or invoice unfolds into a card for those who may open it. The first three open beside the conversation, the others on their own page | `composer` |
| Sidebar sections | They close, and conversations are dragged into sections of your own, or moved there from a menu | `sidebar` |
| Keys | ⌘K, ⌥↑ and ⌥↓, Esc and ⌘⇧A, with 29 others on the sheet (⌘/) | `acceptance`, one step for each |
| Copy link | In every message's menu | `composer`, `history` |
| Pins and topic | Pin to the conversation, with a tab of pins; the topic is set from the header | `composer` |

From the Medium list, one thing isn't here: a time entry from a message, which the blueprint has "with billing" (see OPEN-ITEMS).

## Acceptance list (demo)

- [ ] Rachel and Priya chat in #vendor-nda from two browsers, with typing, presence and unread state updating live.
- [ ] Opening a matter creates its channel with the matter's attorneys as members; closing the matter archives it.
- [ ] A thread reply also sent to the channel shows in both places, and Threads and Activity show it to the people it concerns.
- [ ] A private channel and a direct message stay invisible to a non-member in the sidebar, search, Activity and live updates. After Phase 1, a walled colleague can't see a walled matter's channel.
- [ ] A 10,000-message channel opens within 300 ms locally and scrolls back without jumping.
- [ ] @Spector summarizes a 30-reply thread with each point linked to its message, and the run appears in the AI work log.
- [ ] A side-by-side review against Slack finds nothing missing from the blueprint's Small list.
- [ ] Every shortcut on the sheet works, every flow works by keyboard alone, and axe reports no violations.

### Skipped until a live AI key

Built anyway: the UI, gateway features, access checks and sample fixtures for every AI feature in Slice 6. Waiting for a key: live runs and prompt tuning for @Spector, Catch me up, Thread summary, Search answers and Action items, live scoring of their eval sets, and the Spector direct message's live answers. The @Spector acceptance item is demonstrated with a sample fixture until then, and marked as such in the slice report.
