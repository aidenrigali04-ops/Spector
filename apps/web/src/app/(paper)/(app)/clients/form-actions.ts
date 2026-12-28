"use server";

import { copyForm, deleteForm, makeForms, publishForm, saveForm, turnOffForm, type FormResult } from "@/server/intake-forms";

/* The firm's intake forms, as the signed-in member: the database decides who may change them. */

export async function newForms(from: unknown): Promise<FormResult<{ ids: string[] }>> {
  return makeForms(Array.isArray(from) ? from : []);
}

export async function duplicateForm(id: string): Promise<FormResult<{ ids: string[] }>> {
  return copyForm(String(id));
}

/** Keeps a form as it's being written. */
export async function save(id: string, seen: string, form: unknown): Promise<FormResult<{ seen: string }>> {
  return saveForm(String(id), String(seen), form);
}

export async function publish(id: string, seen: string): Promise<FormResult<{ seen: string }>> {
  return publishForm(String(id), String(seen));
}

export async function turnOff(id: string): Promise<FormResult> {
  return turnOffForm(String(id));
}

export async function removeForm(id: string): Promise<FormResult> {
  return deleteForm(String(id));
}
