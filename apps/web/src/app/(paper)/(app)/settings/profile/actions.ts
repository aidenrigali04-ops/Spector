"use server";

import { parseBarAdmission, parseMemberProfile, type BarAdmissionInput, type MemberProfile, type MemberProfileField } from "@spector/core";
import { refresh } from "next/cache";
import { checkPhoto } from "@/lib/member-photo";
import { clearOwnPhoto, publishCopy, savedNotes, setOwnPhoto, writeOwnProfile } from "@/server/member-profiles";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings → Your profile (S3). Each action runs as the signed-in person; the database decides what they may do
 * (20261224011190_member_profiles) and this explains a refusal in words.
 */

export type ProfileSaved =
  | { ok: true; profile: MemberProfile }
  | { ok: false; message: string; errors?: Partial<Record<MemberProfileField, string>> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILED = "Couldn't save your profile. Try again.";

/** Saves the whole profile. A practicing lawyer's choice and the visibility are checked again by the database. */
export async function saveOwnProfile(input: unknown): Promise<ProfileSaved> {
  const parsed = parseMemberProfile(input);
  if (!parsed.ok) return { ok: false, message: "Check the fields marked below.", errors: parsed.errors };
  const { error } = await tryAsViewer((q, viewer) => writeOwnProfile(q, viewer.id, parsed.profile));
  if (error) {
    if (error.constraint === "member_profiles_lawyers_only_leave_the_firm")
      return { ok: false, message: "Only a lawyer's or a law student's profile can be published.", errors: { visibility: "Say you're a practicing lawyer or a law student first" } };
    console.error("[spector] Couldn't save a profile", error);
    return { ok: false, message: FAILED };
  }
  refresh();
  return { ok: true, profile: parsed.profile };
}

export type PhotoAnswer = { ok: true; photo: string | null } | { ok: false; message: string };

/** Stores the photo in form field `file` (the editor's square crop) as the person's own, judged by its bytes. */
export async function uploadOwnPhoto(form: FormData): Promise<PhotoAnswer> {
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, message: "Choose a photo to upload." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkPhoto(bytes);
  if (!check.ok) return { ok: false, message: check.message };
  const { data, error } = await tryAsViewer((q, viewer) => setOwnPhoto(q, viewer.id, { ...check, bytes }));
  if (error || !data) {
    console.error("[spector] Couldn't store a profile photo", error);
    return { ok: false, message: "Couldn't upload your photo. Try again." };
  }
  refresh();
  return { ok: true, photo: data };
}

/** Takes the photo off the person's profile. */
export async function removeOwnPhoto(): Promise<PhotoAnswer> {
  const { error } = await tryAsViewer((q, viewer) => clearOwnPhoto(q, viewer.id));
  if (error) {
    console.error("[spector] Couldn't remove a profile photo", error);
    return { ok: false, message: "Couldn't remove your photo. Try again." };
  }
  refresh();
  return { ok: true, photo: null };
}

export type BarAnswer = { ok: true } | { ok: false; message?: string; errors?: Partial<Record<keyof BarAdmissionInput, string>> };

/** Adds a bar admission for Spector's staff to check. */
export async function addBarAdmission(input: Record<string, unknown>): Promise<BarAnswer> {
  const parsed = parseBarAdmission(input ?? {}, new Date());
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const a = parsed.value;
  const { error } = await tryAsViewer((q, viewer) =>
    q.query("insert into public.bar_admissions (user_id, state, bar_number, admitted_year) values ($1, $2, $3, $4)", [viewer.id, a.state, a.barNumber, a.admittedYear]),
  );
  if (error) {
    if (error.code === "23505") return { ok: false, errors: { state: "You already added this state. Remove it first to change it." } };
    console.error("[spector] Couldn't add a bar admission", error);
    return { ok: false, message: "Couldn't add that. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Removes one of the person's own bar admissions, checked or not. */
export async function removeBarAdmission(id: string): Promise<{ ok: boolean; message?: string }> {
  if (!UUID.test(String(id))) return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q, viewer) => q.query("delete from public.bar_admissions where id = $1 and user_id = $2", [id, viewer.id]));
  if (error) {
    console.error("[spector] Couldn't remove a bar admission", error);
    return { ok: false, message: "Couldn't remove that. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Answers a request that came through the person's page: an interview's time or a no, or a consultation marked done. */
export async function answerRequest(input: { id: string; answer: "accepted" | "declined" | "done"; time?: string; reply?: string }): Promise<{ ok: boolean; message?: string }> {
  const time = input?.time && !Number.isNaN(Date.parse(input.time)) ? input.time : null;
  if (!input || !UUID.test(String(input.id)) || !["accepted", "declined", "done"].includes(input.answer)) return { ok: false, message: "Couldn't send that. Try again." };
  const reply = typeof input.reply === "string" ? input.reply.trim().slice(0, 1000) : "";
  const { error } = await tryAsViewer((q) => q.query("select public.answer_profile_request($1, $2, $3::timestamptz, $4)", [input.id, input.answer, time, reply || null]));
  if (error) {
    if (error.code === "22023") return { ok: false, message: error.message };
    if (error.code !== "42501") console.error("[spector] Couldn't answer a profile request", error);
    return { ok: false, message: "Couldn't send that. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Turns a consultation request into a lead at the firm its page is under, with the conflict search run on every name in it. */
export async function addRequestToClients(id: string): Promise<{ ok: true; clientId: string } | { ok: false; message: string }> {
  if (!UUID.test(String(id))) return { ok: false, message: "Couldn't add that. Try again." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ client: string }>("select public.add_request_to_clients($1, $2) as client", [id, viewer.firm.id]);
    return r.rows[0]?.client ?? null;
  });
  if (error || !data) {
    if (error?.code === "42501") return { ok: false, message: "This request came through your page at another firm. Switch to that firm to add it." };
    console.error("[spector] Couldn't add a request to Clients", error);
    return { ok: false, message: "Couldn't add that. Try again." };
  }
  refresh();
  return { ok: true, clientId: data };
}

export type PublishAnswer = { ok: true; status: "published" | "pending" } | { ok: false; message: string };

/**
 * Publishes the saved profile under the person's firm: live at once, or waiting for the firm's approval. The page is
 * their advertisement, so what the states' rules say about it (S7) is theirs to settle: `looked` says they've read the
 * notes and keep the words, which is saved with the copy. Being "certified" by nobody named is the one thing that stops it.
 */
export async function publishOwnProfile(input?: { looked?: boolean }): Promise<PublishAnswer> {
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const notes = await savedNotes(q, viewer.id);
    if (notes.some((n) => n.must)) return "must" as const;
    if (notes.length > 0 && input?.looked !== true) return "look" as const;
    return publishCopy(q, viewer.firm.id, notes);
  });
  if (error) {
    if (error.code === "22023") return { ok: false, message: "A firm-only profile isn't published. Choose Link only or Public, save, then publish." };
    if (error.code === "P0002") return { ok: false, message: "Save your profile first, then publish it." };
    console.error("[spector] Couldn't publish a profile", error);
    return { ok: false, message: "Couldn't publish. Try again." };
  }
  if (!data) return { ok: false, message: "Couldn't publish. Try again." };
  if (data === "must") return { ok: false, message: "Your page says you're certified. Add who certified you to your profile first." };
  if (data === "look") return { ok: false, message: "Your state's advertising rules have something to say about this page. Open your profile to see it." };
  refresh();
  return { ok: true, status: data };
}

/** Takes the profile off the web: the live copy and any waiting one. The profile stays, inside the firm. */
export async function withdrawOwnProfile(): Promise<{ ok: boolean; message?: string }> {
  const { error } = await tryAsViewer((q) => q.query("select public.withdraw_member_profile()"));
  if (error) {
    console.error("[spector] Couldn't withdraw a profile", error);
    return { ok: false, message: "Couldn't take it down. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Owners and admins: whether the firm's profiles wait for approval before they publish. */
export async function setProfilesNeedApproval(on: boolean): Promise<{ ok: boolean; message?: string }> {
  if (typeof on !== "boolean") return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query("update public.workspaces set profiles_need_approval = $2 where id = $1 returning id", [viewer.firm.id, on]);
    return r.rows.length > 0;
  });
  if (error || !data) {
    if (error && error.code !== "42501") console.error("[spector] Couldn't change the profile approval rule", error);
    return { ok: false, message: "Only owners and admins change this." };
  }
  refresh();
  return { ok: true };
}


/** Owners and admins: approves or turns down a colleague's waiting copy, with a reason when turning it down. */
export async function decideCopy(input: { id: string; approve: boolean; note?: string }): Promise<{ ok: boolean; message?: string }> {
  const note = typeof input?.note === "string" ? input.note.trim().slice(0, 500) : "";
  if (!input || !UUID.test(String(input.id)) || typeof input.approve !== "boolean") return { ok: false, message: FAILED };
  const { error } = await tryAsViewer((q) => q.query("select public.decide_member_profile($1, $2, $3)", [input.id, input.approve, note || null]));
  if (error) {
    if (error.code === "42501") return { ok: false, message: "Only the firm's owners and admins decide its profiles." };
    if (error.code === "22023") return { ok: false, message: "Someone already decided that one." };
    console.error("[spector] Couldn't decide a profile", error);
    return { ok: false, message: "Couldn't save the decision. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Closes Home's card about claiming a page, for good (S5). */
export async function closeClaimPrompt(): Promise<{ ok: boolean; message?: string }> {
  const { error } = await tryAsViewer((q, viewer) => q.query("update public.profiles set claim_prompt_closed_at = now() where id = $1", [viewer.id]));
  if (error) {
    console.error("[spector] Couldn't close the claim card", error);
    return { ok: false, message: "Couldn't close that. Try again." };
  }
  return { ok: true };
}
