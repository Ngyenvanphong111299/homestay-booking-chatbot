/**
 * DEMO SEED DATA — all business names, phones, prices, holiday/Tết rules,
 * and child surcharge tables are FICTIONAL fixtures for portfolio demo only.
 * Do not treat as real hospitality data.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEMO_HOLIDAYS_HOMESTAY = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Tết Dương lịch 2027",
    startDate: "2027-01-01",
    endDate: "2027-01-02",
    priceMultiplier: 1.5,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Tết Âm lịch giả định 2027",
    startDate: "2027-02-05",
    endDate: "2027-02-10",
    priceMultiplier: 2.0,
  },
];

const DEMO_HOLIDAYS_VILLA = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Lễ 30/4–1/5 giả định",
    startDate: "2027-04-30",
    endDate: "2027-05-01",
    priceMultiplier: 1.4,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Tết Âm lịch giả định 2027",
    startDate: "2027-02-05",
    endDate: "2027-02-10",
    priceMultiplier: 1.8,
  },
];

const DEMO_HOLIDAYS_RESTAURANT = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Đêm giao thừa giả định",
    startDate: "2027-02-05",
    endDate: "2027-02-05",
    priceMultiplier: 1.3,
  },
];

const DEMO_CHILD_HOMESTAY = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ dưới 6 tuổi — miễn phụ thu",
    minAge: 0,
    maxAge: 5,
    surchargeFractionOfAdult: 0,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ 6–11 tuổi — phụ thu 30% giá đêm người lớn",
    minAge: 6,
    maxAge: 11,
    surchargeFractionOfAdult: 0.3,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Từ 12 tuổi tính như người lớn (không phụ thu thêm; đếm sức chứa)",
    minAge: 12,
    maxAge: null,
    surchargeFractionOfAdult: 0,
  },
];

const DEMO_CHILD_VILLA = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ dưới 4 — miễn",
    minAge: 0,
    maxAge: 3,
    surchargeFractionOfAdult: 0,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ 4–10 — phụ thu 25%",
    minAge: 4,
    maxAge: 10,
    surchargeFractionOfAdult: 0.25,
  },
];

const DEMO_CHILD_RESTAURANT = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ dưới 5 — không tính ghế phụ thu",
    minAge: 0,
    maxAge: 4,
    surchargeFractionOfAdult: 0,
  },
  {
    _demoFake: true,
    label: "[DEMO FAKE] Trẻ 5+ — phụ thu bàn 10% giá slot",
    minAge: 5,
    maxAge: null,
    surchargeFractionOfAdult: 0.1,
  },
];

async function main() {
  // Wipe demo tables for idempotent seed
  await prisma.zaloMessage.deleteMany();
  await prisma.calendarBlock.deleteMany();
  await prisma.bookingRequest.deleteMany();
  await prisma.chatSession.deleteMany();
  await prisma.inventoryUnit.deleteMany();
  await prisma.tenant.deleteMany();

  const gioMuoi = await prisma.tenant.create({
    data: {
      slug: "homestay-gio-muoi",
      name: "Homestay Gió Muối",
      type: "homestay",
      tagline: "Homestay giả lập ven biển — dữ liệu demo",
      description:
        "Tenant demo: 3 hạng phòng. Giá ngày thường/cuối tuần, rule Tết và phụ thu trẻ em là FICTIONAL fixtures.",
      brandColor: "#0F4C5C",
      accentColor: "#E36414",
      depositPercent: 30,
      checkInTime: "14:00",
      checkOutTime: "11:00",
      contactPhone: "0900 000 001",
      contactZalo: "0900000001",
      bankName: "[DEMO] NH Fake Biển Đông",
      bankAccountName: "HOMESTAY GIO MUOI DEMO",
      bankAccountNumber: "000011112222",
      policiesJson: JSON.stringify({
        checkInNote: "Nhận phòng từ 14:00, trả trước 11:00.",
        cancellation: "Huỷ trước 48h — demo policy.",
        pets: "Không thú cưng.",
        smoking: "Không hút thuốc trong phòng.",
        extraNotes: ["Dữ liệu giả — không phải cơ sở thật."],
      }),
      faqJson: JSON.stringify([
        {
          q: "Wifi?",
          a: "Wifi demo: GioMuoi_Guest / demopass (không dùng mật khẩu thật).",
        },
        {
          q: "Đường đi?",
          a: "Từ ngã ba Ninh Hòa giả định: đi theo QL1 khoảng 20 phút (FAQ demo).",
        },
        {
          q: "Bãi tắm?",
          a: "Cách bãi tắm demo khoảng 400m đi bộ.",
        },
      ]),
      holidayRulesJson: JSON.stringify(DEMO_HOLIDAYS_HOMESTAY),
      childRulesJson: JSON.stringify(DEMO_CHILD_HOMESTAY),
      inventoryUnits: {
        create: [
          {
            code: "don-view-vuon",
            name: "Phòng đơn view vườn",
            kind: "room_class",
            description: "1 giường đơn, tối đa 1 người lớn + 1 trẻ.",
            capacityAdults: 1,
            capacityChildren: 1,
            quantity: 2,
            weekdayPriceVnd: 350_000,
            weekendPriceVnd: 420_000,
            amenitiesJson: JSON.stringify(["Wifi", "Máy lạnh", "View vườn"]),
            sortOrder: 1,
          },
          {
            code: "doi-huong-bien",
            name: "Phòng đôi hướng biển",
            kind: "room_class",
            description: "1 giường đôi, 2 người lớn + 1 trẻ.",
            capacityAdults: 2,
            capacityChildren: 1,
            quantity: 3,
            weekdayPriceVnd: 550_000,
            weekendPriceVnd: 680_000,
            amenitiesJson: JSON.stringify(["Wifi", "Máy lạnh", "Ban công"]),
            sortOrder: 2,
          },
          {
            code: "gia-dinh-suite",
            name: "Suite gia đình",
            kind: "room_class",
            description: "2 giường, 4 người lớn + 2 trẻ.",
            capacityAdults: 4,
            capacityChildren: 2,
            quantity: 1,
            weekdayPriceVnd: 950_000,
            weekendPriceVnd: 1_150_000,
            amenitiesJson: JSON.stringify(["Bếp nhỏ", "Wifi", "2 phòng ngủ"]),
            sortOrder: 3,
          },
        ],
      },
    },
    include: { inventoryUnits: true },
  });

  const villa = await prisma.tenant.create({
    data: {
      slug: "villa-ba-mai",
      name: "Villa Ba Mái",
      type: "villa",
      tagline: "Thuê nguyên căn — dữ liệu demo",
      description:
        "Tenant demo: 1 villa nguyên căn. Giá tuần/cuối tuần khác nhau. Holiday rules are DEMO FAKE.",
      brandColor: "#1B4332",
      accentColor: "#D4A373",
      depositPercent: 40,
      checkInTime: "15:00",
      checkOutTime: "12:00",
      contactPhone: "0900 000 002",
      contactZalo: "0900000002",
      bankName: "[DEMO] NH Fake Rừng Dừa",
      bankAccountName: "VILLA BA MAI DEMO",
      bankAccountNumber: "333344445555",
      policiesJson: JSON.stringify({
        checkInNote: "Nhận từ 15:00.",
        cancellation: "Cọc không hoàn nếu huỷ trong 7 ngày — demo.",
        pets: "Thú nhỏ có báo trước.",
        smoking: "Chỉ ngoài trời.",
        extraNotes: ["Nguyên căn — không chia phòng."],
      }),
      faqJson: JSON.stringify([
        { q: "Sức chứa?", a: "Tối đa 8 người lớn + 4 trẻ (demo)." },
        { q: "Bếp?", a: "Bếp đầy đủ, chợ demo cách 1km." },
        { q: "Đậu xe?", a: "2 ô tô trong sân (demo)." },
      ]),
      holidayRulesJson: JSON.stringify(DEMO_HOLIDAYS_VILLA),
      childRulesJson: JSON.stringify(DEMO_CHILD_VILLA),
      inventoryUnits: {
        create: [
          {
            code: "villa-nguyen-can",
            name: "Villa Ba Mái nguyên căn",
            kind: "villa",
            description: "3 phòng ngủ, hồ bơi giả lập, thuê cả căn.",
            capacityAdults: 8,
            capacityChildren: 4,
            quantity: 1,
            weekdayPriceVnd: 3_500_000,
            weekendPriceVnd: 4_800_000,
            amenitiesJson: JSON.stringify(["Hồ bơi", "Bếp", "BBQ", "Wifi"]),
            sortOrder: 1,
          },
        ],
      },
    },
    include: { inventoryUnits: true },
  });

  const quan = await prisma.tenant.create({
    data: {
      slug: "quan-com-da-nhat",
      name: "Quán Cơm Đá Nhạt",
      type: "restaurant",
      tagline: "Đặt bàn theo khung giờ — dữ liệu demo",
      description:
        "Tenant demo nhà hàng: đặt bàn theo ngày, slot giờ và số khách. Không phải lịch phòng ngủ.",
      brandColor: "#6B2D5C",
      accentColor: "#F4A261",
      depositPercent: 20,
      checkInTime: "10:00",
      checkOutTime: "21:00",
      contactPhone: "0900 000 003",
      contactZalo: "0900000003",
      bankName: "[DEMO] NH Fake Chợ Đá",
      bankAccountName: "QUAN COM DA NHAT DEMO",
      bankAccountNumber: "666677778888",
      policiesJson: JSON.stringify({
        checkInNote: "Giữ bàn 15 phút sau giờ hẹn (demo).",
        cancellation: "Huỷ trước 2 giờ.",
        pets: "Không.",
        smoking: "Khu vực ngoài trời.",
        extraNotes: ["Giá slot là phí giữ bàn demo, không gồm món ăn."],
      }),
      faqJson: JSON.stringify([
        {
          q: "Thực đơn?",
          a: "Cơm gà, cá kho, canh chua — menu demo ngắn.",
        },
        { q: "Giờ mở cửa?", a: "10:00–21:00 hàng ngày (demo)." },
        { q: "Gửi xe?", a: "Có bãi xe máy miễn phí (demo)." },
      ]),
      holidayRulesJson: JSON.stringify(DEMO_HOLIDAYS_RESTAURANT),
      childRulesJson: JSON.stringify(DEMO_CHILD_RESTAURANT),
      inventoryUnits: {
        create: [
          {
            code: "ban-2",
            name: "Bàn 2 người",
            kind: "table",
            description: "Bàn nhỏ gần cửa sổ.",
            capacityAdults: 2,
            capacityChildren: 1,
            quantity: 4,
            weekdayPriceVnd: 50_000,
            weekendPriceVnd: 80_000,
            amenitiesJson: JSON.stringify(["Gần cửa sổ"]),
            sortOrder: 1,
          },
          {
            code: "ban-4",
            name: "Bàn 4 người",
            kind: "table",
            description: "Bàn tiêu chuẩn.",
            capacityAdults: 4,
            capacityChildren: 2,
            quantity: 5,
            weekdayPriceVnd: 100_000,
            weekendPriceVnd: 150_000,
            amenitiesJson: JSON.stringify(["Giữa quán"]),
            sortOrder: 2,
          },
          {
            code: "ban-lon-8",
            name: "Bàn lớn 8 người",
            kind: "table",
            description: "Bàn đoàn.",
            capacityAdults: 8,
            capacityChildren: 4,
            quantity: 2,
            weekdayPriceVnd: 200_000,
            weekendPriceVnd: 300_000,
            amenitiesJson: JSON.stringify(["Phòng riêng nhỏ"]),
            sortOrder: 3,
          },
        ],
      },
    },
    include: { inventoryUnits: true },
  });

  // Seed some busy days so availability demos are interesting
  const doi = gioMuoi.inventoryUnits.find((u) => u.code === "doi-huong-bien")!;
  const suite = gioMuoi.inventoryUnits.find((u) => u.code === "gia-dinh-suite")!;
  const villaUnit = villa.inventoryUnits[0]!;
  const ban4 = quan.inventoryUnits.find((u) => u.code === "ban-4")!;

  // Block all 3 double rooms on a sample weekend (sold out)
  for (const date of ["2027-03-13", "2027-03-14"]) {
    await prisma.calendarBlock.create({
      data: {
        inventoryUnitId: doi.id,
        date,
        quantity: 3,
        reason: "manual",
      },
    });
  }
  // Suite busy one night
  await prisma.calendarBlock.create({
    data: {
      inventoryUnitId: suite.id,
      date: "2027-03-20",
      quantity: 1,
      reason: "manual",
    },
  });
  // Villa busy
  for (const date of ["2027-03-06", "2027-03-07"]) {
    await prisma.calendarBlock.create({
      data: {
        inventoryUnitId: villaUnit.id,
        date,
        quantity: 1,
        reason: "manual",
      },
    });
  }
  // Restaurant tables mostly busy on a Saturday dinner demo date
  await prisma.calendarBlock.create({
    data: {
      inventoryUnitId: ban4.id,
      date: "2027-03-13",
      quantity: 5,
      reason: "manual",
    },
  });

  console.log("Seeded fictional tenants:");
  console.log("-", gioMuoi.slug);
  console.log("-", villa.slug);
  console.log("-", quan.slug);
  console.log("NOTE: Holiday/Tết and child surcharge rules are DEMO FAKE fixtures.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
