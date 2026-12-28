"use server";

import type { Queryable } from "@spector/db";
import { call } from "@/server/sql";
import { channelPeople, findChannels, type ChannelPeople, type ChannelQuery, type ChannelsPage } from "./channels";
import { asLoaded, asResult, CLOSED, isId, type Result } from "./write";

/*
 * Making a channel, being in it, and looking after it, over the database's functions: they check who may, say in the
 * channel what was done, and word their refusals for people.
 */

export interface NewChannel {
  name: string;
  description: string;
  isPrivate: boolean;
  people: string[];
}

/** Makes a channel and gives back its id. */
export async function createChannel({ name, description, isPrivate, people }: NewChannel): Promise<Result<string>> {
  if (typeof name !== "string" || typeof description !== "string" || !Array.isArray(people) || !people.every(isId)) return { ok: false, error: "That channel can't be made." };
  return asResult((q, viewer) => call<string>(q, "public.channel_create($1, $2, $3, $4, $5::uuid[])", [viewer.firm.id, name, description, isPrivate === true, people]));
}

const run = async (channelId: string, write: (q: Queryable) => Promise<unknown>): Promise<Result<null>> => {
  if (!isId(channelId)) return { ok: false, error: CLOSED };
  return asResult(async (q) => {
    await write(q);
    return null;
  });
};

export async function joinChannel(channelId: string): Promise<Result<null>> {
  return run(channelId, (q) => q.query("select public.channel_join($1)", [channelId]));
}

export async function leaveChannel(channelId: string): Promise<Result<null>> {
  return run(channelId, (q) => q.query("select public.channel_leave($1)", [channelId]));
}

/** Adds colleagues, and gives back those who weren't in it. */
export async function addPeople(channelId: string, people: string[]): Promise<Result<string[]>> {
  if (!isId(channelId) || !Array.isArray(people) || !people.every(isId)) return { ok: false, error: CLOSED };
  return asResult((q) => call<string[]>(q, "public.channel_add($1, $2::uuid[])", [channelId, people]));
}

export async function removePerson(channelId: string, userId: string): Promise<Result<null>> {
  if (!isId(userId)) return { ok: false, error: "They aren't in this channel." };
  return run(channelId, (q) => q.query("select public.channel_remove($1, $2)", [channelId, userId]));
}

export async function setManager(channelId: string, userId: string, manager: boolean): Promise<Result<null>> {
  if (!isId(userId)) return { ok: false, error: "They aren't in this channel." };
  return run(channelId, (q) => q.query("select public.channel_set_manager($1, $2, $3)", [channelId, userId, manager === true]));
}

/** Renames a channel and gives back the name it has: lowercase, with hyphens for spaces. */
export async function renameChannel(channelId: string, name: string): Promise<Result<string>> {
  if (!isId(channelId) || typeof name !== "string") return { ok: false, error: CLOSED };
  return asResult((q) => call<string>(q, "public.channel_rename($1, $2)", [channelId, name]));
}

export async function describeChannel(channelId: string, description: string): Promise<Result<null>> {
  if (typeof description !== "string") return { ok: false, error: "That description can't be saved." };
  return run(channelId, (q) => q.query("select public.channel_describe($1, $2)", [channelId, description]));
}

/** Makes a public channel private, for good. */
export async function makePrivate(channelId: string): Promise<Result<null>> {
  return run(channelId, (q) => q.query("select public.channel_make_private($1)", [channelId]));
}

export async function archiveChannel(channelId: string, archived: boolean): Promise<Result<null>> {
  return run(channelId, (q) => q.query("select public.channel_archive($1, $2)", [channelId, archived === true]));
}

export async function listChannels(query: ChannelQuery, most?: number): Promise<Result<ChannelsPage>> {
  return asLoaded(() => findChannels(query, most), "Couldn't load the channels.");
}

export async function peopleIn(channelId: string): Promise<Result<ChannelPeople>> {
  return asLoaded(() => channelPeople(channelId), "Couldn't load who's here.");
}
