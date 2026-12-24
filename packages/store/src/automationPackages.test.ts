import { afterEach, expect, it } from "vitest";
import { openUserStore, type UserStore } from "./store.ts";

/** The installed packages in the user's store (AU-145). Invented data only. */
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

it("AU-145: the packages installed, the last first; one taken away keeps what it took, and comes back", () => {
  const store = openUserStore(":memory:");
  stores.push(store);
  const j = store.journal;
  const one = (id: string, installed: number) => ({
    id,
    name: `Paquete ${id}`,
    doc: "{}",
    device: "d_ejemplo",
    installed,
  });
  j.keepAutomationPackage(one("k_1", 1000));
  j.keepAutomationPackage(one("k_2", 2000));
  expect(j.automationPackages().map((p) => p.id)).toEqual(["k_2", "k_1"]);
  j.setAutomationPackageDeleted("k_2", true, '{"took":1}');
  expect(j.automationPackages().map((p) => p.id)).toEqual(["k_1"]);
  expect(j.automationPackage("k_2")).toMatchObject({ deleted: true, doc: '{"took":1}' });
  j.setAutomationPackageDeleted("k_2", false, "{}");
  expect(j.automationPackages()).toHaveLength(2);
  expect(j.automationPackage("k_3")).toBeNull();
});
