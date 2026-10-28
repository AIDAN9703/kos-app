import { describe, expect, it } from "vitest";
import { insuranceFilePath, insuranceFolder } from "./insurance-file";

const ENDPOINT = "https://ik.imagekit.io/kos";
const BOAT = "6f1c2b0e-8d2a-4a51-9d7e-3f1b2c4d5e6f";

describe("insuranceFilePath", () => {
  it("finds a file in the boat's own insurance folder", () => {
    expect(insuranceFolder(BOAT)).toBe(`/boats/${BOAT}/insurance`);
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}/insurance/insurance_1_ab12.pdf`, ENDPOINT, BOAT)).toBe(
      `/boats/${BOAT}/insurance/insurance_1_ab12.pdf`
    );
    // A trailing slash on the endpoint, and a query on the URL, don't matter.
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}/insurance/p.jpg?updatedAt=1`, `${ENDPOINT}/`, BOAT)).toBe(
      `/boats/${BOAT}/insurance/p.jpg`
    );
  });

  it("never signs anything else", () => {
    const other = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    // Another boat's policy, a photo, another host, the folder itself, a way out of it.
    expect(insuranceFilePath(`${ENDPOINT}/boats/${other}/insurance/p.pdf`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}-kismet/a.jpg`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`https://evil.example/boats/${BOAT}/insurance/p.pdf`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`${ENDPOINT}.evil.example/boats/${BOAT}/insurance/p.pdf`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}/insurance/`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}/insurance/../../${other}/insurance/p.pdf`, ENDPOINT, BOAT)).toBeNull();
    expect(insuranceFilePath(`${ENDPOINT}/boats/${BOAT}/insurance/p.pdf`, "", BOAT)).toBeNull();
  });
});
