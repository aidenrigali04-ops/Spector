"use server";

import { parseMemberProfile, type MemberProfile, type MemberProfileField } from "@spector/core";
import { refresh } from "next/cache";
import { checkPhoto } from "@/lib/member-photo";
import { clearOwnPhoto, setOwnPhoto, writeOwnProfile } from "@/server/member-profiles";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings → Your profile (S3). Each action runs as the signed-in person; the database decides what they may do
 * (20261224005190_member_profiles) and this explains a refusal in words.
 */

export type ProfileSaved =
  | { ok: true; profile: MemberProfile }
  | { ok: false; message: string; errors?: Partial<Record<MemberProfileField, string>> };

const FAILED = "Couldn't save your profile. Try again.";

/** Saves the whole profile. A practicing lawyer's choice and the visibility are checked again by the database. */
export async function saveOwnProfile(input: unknown): Promise<ProfileSaved> {
  const parsed = parseMemberProfile(input);
  if (!parsed.ok) return { ok: false, message: "Check the fields marked below.", errors: parsed.errors };
  const { error } = await tryAsViewer((q, viewer) => writeOwnProfile(q, viewer.id, parsed.profile));
  if (error) {
    if (error.constraint === "member_profiles_lawyers_only_leave_the_firm")
      return { ok: false, message: "Only a practicing lawyer's profile can leave the firm.", errors: { visibility: "Choose Firm only, or say you're a practicing lawyer" } };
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

export type PublishAnswer = { ok: true; status: "published" | "pending" } | { ok: false; message: string };

/** Publishes the saved profile under the person's firm: live at once, or waiting for the firm's approval. */
export async function publishOwnProfile(): Promise<PublishAnswer> {
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query<{ status: "published" | "pending" }>("select status from public.publish_member_profile($1)", [viewer.firm.id]);
    return r.rows[0]?.status ?? null;
  });
  if (error) {
    if (error.code === "22023") return { ok: false, message: "A firm-only profile isn't published. Choose Link only or Public, save, then publish." };
    if (error.code === "P0002") return { ok: false, message: "Save your profile first, then publish it." };
    console.error("[spector] Couldn't publish a profile", error);
    return { ok: false, message: "Couldn't publish. Try again." };
  }
  if (!data) return { ok: false, message: "Couldn't publish. Try again." };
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
