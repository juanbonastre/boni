import { expect, it } from "vitest";
import { forgetUnread, keepUnread, unreadOf } from "./unreadTyping.ts";

it("task 211 · what does not read is kept for its row and field until it is forgotten", () => {
  keepUnread("r1", "f_web", "ejemplo");
  keepUnread("r1", "f_correo", "ana@");
  keepUnread("r2", "f_web", "otra");
  expect(unreadOf("r1", "f_web")).toBe("ejemplo");
  forgetUnread("r1", "f_web");
  expect([unreadOf("r1", "f_web"), unreadOf("r1", "f_correo")]).toEqual([undefined, "ana@"]);
  forgetUnread("r1");
  expect([unreadOf("r1", "f_correo"), unreadOf("r2", "f_web")]).toEqual([undefined, "otra"]);
  forgetUnread("r2", "f_web");
  forgetUnread("r3");
  expect(unreadOf("r2", "f_web")).toBeUndefined();
});
