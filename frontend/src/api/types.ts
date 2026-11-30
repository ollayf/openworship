import type { components } from "./schema";

type S = components["schemas"];

export type ClientConfig = S["ClientConfig"];
export type MeOut = S["MeOut"];
export type WorkspaceOut = S["WorkspaceOut"];
export type MemberOut = S["MemberOut"];
export type ItemOut = S["ItemOut"];
export type ItemKind = ItemOut["kind"];
export type SetOut = S["SetOut"];
export type SetDetail = S["SetDetail"];
export type EntryOut = S["EntryOut"];
export type EntryIn = S["EntryIn"];
export type LiveOut = S["LiveOut"];
export type ApiLiveState = S["LiveState"];
export type SetLinkOut = S["SetLinkOut"];
export type MediaOut = S["MediaOut"];
export type UsageOut = S["UsageOut"];
export type InvitationOut = S["InvitationOut"];
export type InvitationPreview = S["InvitationPreview"];
export type ScreenView = S["ScreenView"];
export type FollowView = S["FollowView"];
export type PublicSet = S["PublicSet"];
export type PublicItem = S["PublicItem"];
export type ImportOut = S["ImportOut"];
export type AgentKeyOut = S["AgentKeyOut"];
export type AgentKeyMade = S["AgentKeyMade"];
export type PreviewView = S["PreviewView"];
