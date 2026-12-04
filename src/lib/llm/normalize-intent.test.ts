import { describe, expect, it } from "vitest";
import {
  extractGuestCounts,
  extractGuestName,
  extractUnitPreference,
  extractVietnamesePhone,
  normalizeGuestIntent,
} from "./normalize-intent";
import type { GuestIntent } from "@/lib/types";

describe("normalize-intent", () => {
  it("extracts VN phone and English name for provide_contact", () => {
    const phone = extractVietnamesePhone("My name is Lan, 0901111222");
    const name = extractGuestName("My name is Lan, 0901111222");
    expect(phone).toBe("0901111222");
    expect(name?.toLowerCase()).toContain("lan");

    const draft: GuestIntent = {
      intent: "book",
      language: "en",
    };
    const n = normalizeGuestIntent("My name is Lan, 0901111222", draft, {
      today: "2027-03-01",
      tenantType: "villa",
    });
    expect(n.intent).toBe("provide_contact");
    expect(n.guestPhone).toBe("0901111222");
  });

  it("extracts villa 5 người and bàn 4 người with child", () => {
    expect(extractGuestCounts("13/3-15/3 villa 5 người giá?").adults).toBe(5);
    const q = extractGuestCounts("Bàn 4 người 15/3 có 1 trẻ 6 tuổi");
    expect(q.adults).toBe(4);
    expect(q.childrenAges).toEqual([6]);
  });

  it("maps bàn 4 to ban-4 preference (sold-out path)", () => {
    expect(extractUnitPreference("Còn bàn 4 ngày 13/3 lúc 19h không 4 khách", "restaurant")).toBe(
      "ban-4"
    );
  });

  it("resolves relative dates in normalize, ignoring model ISO", () => {
    const draft: GuestIntent = {
      intent: "availability",
      language: "vi",
      checkIn: "2099-01-01",
      checkOut: "2099-01-02",
      adults: 2,
    };
    const n = normalizeGuestIntent("Cuối tuần này còn phòng đôi 2 khách không?", draft, {
      today: "2027-03-01",
      tenantType: "homestay",
    });
    expect(n.checkIn).toBe("2027-03-06");
    expect(n.checkOut).toBe("2027-03-08");
    expect(n.nights).toBe(2);
    expect(n.adults).toBe(2);
    expect(n.unitPreference).toBe("đôi");
  });

  it("resolves mai / hôm nay / ngày kia / tuần sau / explicit D/M/YYYY", () => {
    const base = { intent: "availability" as const, language: "vi" as const };
    expect(
      normalizeGuestIntent("Mai còn phòng đơn không 1 người", base, {
        today: "2027-03-01",
        tenantType: "homestay",
      }).checkOut
    ).toBe("2027-03-03");
    expect(
      normalizeGuestIntent("Hôm nay còn phòng không 2 người", base, {
        today: "2027-03-01",
        tenantType: "homestay",
      }).checkIn
    ).toBe("2027-03-01");
    expect(
      normalizeGuestIntent("Ngày kia phòng đôi 2 người", base, {
        today: "2027-03-01",
        tenantType: "homestay",
      }).checkOut
    ).toBe("2027-03-04");
    expect(
      normalizeGuestIntent("Tuần sau villa 2 đêm 5 khách", base, {
        today: "2027-03-01",
        tenantType: "villa",
      }).checkIn
    ).toBe("2027-03-08");
    expect(
      normalizeGuestIntent("5/2/2027 bàn 4 người 18h", base, {
        today: "2027-03-01",
        tenantType: "restaurant",
      }).checkIn
    ).toBe("2027-02-05");
  });
});
