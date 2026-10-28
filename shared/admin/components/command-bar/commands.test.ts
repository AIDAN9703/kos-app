import { describe, expect, it } from "vitest";
import { matchCommands } from "./commands";

const items = [
  { label: "Today", keywords: "dashboard home" },
  { label: "Trips", keywords: "leads inquiries bookings" },
  { label: "New trip or lead", keywords: "booking quote inquiry" },
  { label: "New boat", keywords: "yacht listing" },
  { label: "People", keywords: "customers owners" },
];

describe("matchCommands", () => {
  it("keeps everything for an empty query", () => {
    expect(matchCommands("  ", items)).toEqual(items);
  });

  it("finds by the start of any word of the label or keywords", () => {
    expect(matchCommands("lead", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
    expect(matchCommands("cust", items).map((i) => i.label)).toEqual(["People"]);
    expect(matchCommands("ead", items)).toEqual([]);
  });

  it("needs every word, and lists labels that start with the query first", () => {
    expect(matchCommands("new tr", items).map((i) => i.label)).toEqual(["New trip or lead"]);
    expect(matchCommands("trip", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
    expect(matchCommands("book", items).map((i) => i.label)).toEqual(["Trips", "New trip or lead"]);
  });
});
