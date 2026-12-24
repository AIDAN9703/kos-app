import { describe, expect, it } from "vitest";
import { croppedPhoto, photoDownload } from "./photo-sizes";

const PHOTO = "https://ik.imagekit.io/demo/boats/sunset.jpg";
const ELSEWHERE = "https://images.example.com/boat.jpg?w=2000";

const query = (address: string) => Object.fromEntries(new URL(address).searchParams);

describe("photo sizes", () => {
  it("crops to each size, around the subject, as a JPEG", () => {
    expect(query(croppedPhoto(PHOTO, "PORTRAIT")).tr).toBe("w-1080,h-1350,fo-auto,f-jpg,q-90");
    expect(query(croppedPhoto(PHOTO, "SQUARE")).tr).toBe("w-1080,h-1080,fo-auto,f-jpg,q-90");
    expect(query(croppedPhoto(PHOTO, "STORY")).tr).toBe("w-1080,h-1920,fo-auto,f-jpg,q-90");
    expect(croppedPhoto(PHOTO, "STORY").split("?")[0]).toBe(PHOTO);
  });

  it("replaces a size already in the address, and keeps the rest of it", () => {
    expect(query(croppedPhoto(`${PHOTO}?updatedAt=17&tr=w-400,h-300`, "SQUARE"))).toEqual({
      updatedAt: "17",
      tr: "w-1080,h-1080,fo-auto,f-jpg,q-90",
    });
  });

  it("names the file after the post and its size, in plain letters", () => {
    const named = (name: string) => query(photoDownload(PHOTO, "PORTRAIT", name));
    expect(named("Sunset charter reel")).toEqual({
      tr: "w-1080,h-1350,fo-auto,f-jpg,q-90",
      "ik-attachment": "true",
      "ik-attachment-filename": "sunset-charter-reel-portrait",
    });
    expect(named(" Café & Señorita: 50% off! ")["ik-attachment-filename"]).toBe(
      "cafe-senorita-50-off-portrait"
    );
    expect(named("🌅")["ik-attachment-filename"]).toBe("kos-yachts-portrait");
  });

  it("leaves a photo from another host as it is", () => {
    expect(croppedPhoto(ELSEWHERE, "SQUARE")).toBe(ELSEWHERE);
    expect(photoDownload(ELSEWHERE, "SQUARE", "Boat")).toBe(ELSEWHERE);
  });
});
