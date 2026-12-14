import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath (open-redirect guard)", () => {
  it("keeps same-site paths", () => {
    expect(safeNextPath("/admin/menu", "/admin")).toBe("/admin/menu");
    expect(safeNextPath("/admin/menu?category=x", "/admin")).toBe("/admin/menu?category=x");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "admin",
    "",
    null,
    undefined,
  ])("rejects %s", (input) => {
    expect(safeNextPath(input, "/admin")).toBe("/admin");
  });
});
