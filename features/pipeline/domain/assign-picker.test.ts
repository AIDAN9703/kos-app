import { describe, expect, it } from "vitest";
import { assigneeTag, assignLock, assignOptions, staffLabel } from "./assign-picker";

const ann = { userId: "u-ann", name: "Ann Lee" };
const ben = { userId: "u-ben", name: "Ben Gindhart" };
const coast = { userId: "u-coast", name: "Coast Charters" };

describe("assigneeTag and staffLabel", () => {
  it("tag a broker, never an admin or no one", () => {
    expect(assigneeTag({ ...coast, broker: true })).toBe("Broker");
    expect(assigneeTag({ ...ann, broker: false })).toBeNull();
    expect(assigneeTag({ broker: undefined })).toBeNull();
    expect(assigneeTag(null)).toBeNull();
    expect(staffLabel({ ...coast, broker: true })).toBe("Coast Charters · Broker");
    expect(staffLabel(ann)).toBe("Ann Lee");
  });
});

describe("assignOptions", () => {
  it("offers the admins, and the guest's own broker only to a super admin", () => {
    expect(assignOptions([ben, ann], coast, false)).toEqual([ann, ben]);
    expect(assignOptions([ben, ann], coast, true)).toEqual([ann, ben, { ...coast, broker: true }]);
    expect(assignOptions([ben, ann], null, true)).toEqual([ann, ben]);
    // An admin listed already isn't offered twice.
    expect(assignOptions([ann], ann, true)).toEqual([ann]);
  });
});

describe("assignLock", () => {
  it("keeps a broker's trip or lead read only for a plain admin", () => {
    const broker = { ...coast, broker: true };
    expect(assignLock(broker, false, "trip")).toBe("Only a super admin can move a broker's trip.");
    expect(assignLock(broker, false, "lead")).toBe("Only a super admin can move a broker's lead.");
    expect(assignLock(broker, true, "trip")).toBeNull();
    expect(assignLock({ ...ann, broker: false }, false, "trip")).toBeNull();
    expect(assignLock(null, false, "lead")).toBeNull();
  });
});
