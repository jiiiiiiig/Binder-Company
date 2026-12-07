export const BINDER_ACCESS_OWNER_EMAIL = "owner@example.invalid";

export type BinderAccessRole = "admin" | "editor" | "viewer";

export function normalizeAuthorizedEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isBinderAccessOwner(email?: string | null) {
  return normalizeAuthorizedEmail(email || "") === BINDER_ACCESS_OWNER_EMAIL;
}

export function accessRoleLabel(role: BinderAccessRole) {
  return role === "admin" ? "관리자" : role === "editor" ? "수정 가능" : "조회 전용";
}
