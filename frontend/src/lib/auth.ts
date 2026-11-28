import { getSignIn } from "@/adapters/signin";
import { noteUserSignOut } from "./session-lost";

export async function signOut() {
  if (typeof window !== "undefined") noteUserSignOut(window.localStorage, Date.now());
  try {
    await (await getSignIn()).signOut();
  } catch (e) {
    console.error("[auth] signOut failed:", e);
  }
  return { error: null };
}

export async function getSession() {
  try {
    return await (await getSignIn()).current();
  } catch {
    return null;
  }
}
