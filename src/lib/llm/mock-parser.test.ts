import { describe, expect, it } from "vitest";
import { parseGuestMessageMock } from "./mock-parser";

describe("mock parser", () => {
  it("parses availability with guests and dates", () => {
    const i = parseGuestMessageMock(
      "Cho hỏi còn phòng đôi không 12/5 đến 14/5 cho 2 người lớn 1 trẻ 8 tuổi",
      { today: "2027-03-01", tenantType: "homestay" }
    );
    expect(i.intent).toBe("availability");
    expect(i.checkIn).toBe("2027-05-12");
    expect(i.checkOut).toBe("2027-05-14");
    expect(i.adults).toBe(2);
    expect(i.childrenAges).toEqual([8]);
    expect(i.unitPreference).toBe("đôi");
  });

  it("detects bargain as handoff intent", () => {
    const i = parseGuestMessageMock("bớt giá được không", {
      today: "2027-03-01",
      tenantType: "homestay",
    });
    expect(i.intent).toBe("bargain");
  });

  it("extracts name and phone", () => {
    const i = parseGuestMessageMock("Tên tôi là Nguyễn Văn A, 0912345678", {
      today: "2027-03-01",
      tenantType: "homestay",
    });
    expect(i.intent).toBe("provide_contact");
    expect(i.guestPhone).toBe("0912345678");
    expect(i.guestName?.toLowerCase()).toContain("nguyễn văn a");
  });

  it("parses restaurant slot", () => {
    const i = parseGuestMessageMock("Đặt bàn 4 người tối 18h ngày 13/3", {
      today: "2027-03-01",
      tenantType: "restaurant",
    });
    expect(i.slotStart).toBe("18:00");
    expect(i.checkIn).toBe("2027-03-13");
    expect(i.adults).toBe(4);
  });
});
