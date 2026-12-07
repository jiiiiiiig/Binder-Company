import assert from "node:assert/strict";
import {accessRoleLabel,BINDER_ACCESS_OWNER_EMAIL,isBinderAccessOwner,normalizeAuthorizedEmail} from "../app/access-control.ts";

assert.equal(BINDER_ACCESS_OWNER_EMAIL,"owner@example.invalid");
assert.equal(normalizeAuthorizedEmail(" Editor@Example.Invalid "),"editor@example.invalid");
assert.equal(isBinderAccessOwner(BINDER_ACCESS_OWNER_EMAIL.toUpperCase()),true);
assert.equal(isBinderAccessOwner("outsider@example.invalid"),false);
assert.equal(accessRoleLabel("admin"),"관리자");
assert.equal(accessRoleLabel("editor"),"수정 가능");
assert.equal(accessRoleLabel("viewer"),"조회 전용");
console.log("access control tests passed");
