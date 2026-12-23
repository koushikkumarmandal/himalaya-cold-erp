import bcrypt from "bcryptjs";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "./index";
import * as s from "./schema";
import { PERMISSIONS, ROLE_DEFS } from "../lib/permissions";
import { IN_STOCK, createLoading, createUnloading } from "../server/services/inventory";
import { createBond } from "../server/services/bonds";

export async function seedDatabase(db: DB): Promise<void> {
  console.log("[seed] Starting cold storage seed…");
  const { toDateStr, addDaysStr, round2, nextNumber, notify } = await import("../server/services/core");
  const { createFarmer } = await import("../server/services/farmers");
  const { createLoan, repayLoan, getLoanPosition } = await import("../server/services/loans");
  const { recordPayment } = await import("../server/services/billing");

  const today = toDateStr();
  const currentMonth = today.slice(0, 7);

  /* ------------------------- Roles & permissions ------------------------- */
  const roleRows = await db
    .insert(s.roles)
    .values(ROLE_DEFS.map((r) => ({ code: r.code, name: r.name, description: r.description, isSystem: true })))
    .returning();
  const roleByCode = new Map(roleRows.map((r) => [r.code, r]));
  const permRows = await db.insert(s.permissions).values(PERMISSIONS).returning();
  const permByCode = new Map(permRows.map((p) => [p.code, p]));
  const rolePermValues: { roleId: number; permissionId: number }[] = [];
  for (const def of ROLE_DEFS) {
    const role = roleByCode.get(def.code)!;
    for (const code of def.permissions) {
      const p = permByCode.get(code);
      if (p) rolePermValues.push({ roleId: role.id, permissionId: p.id });
    }
  }
  await db.insert(s.rolePermissions).values(rolePermValues);

  /* ------------------------------ Users ---------------------------------- */
  const password = process.env.SEED_ADMIN_PASSWORD || "Admin@123";
  const passwordHash = bcrypt.hashSync(password, 10);
  const userDefs = [
    { name: "Aarav Sharma", email: "admin@himalayacold.in", role: "super_admin" },
    { name: "Priya Nair", email: "administrator@himalayacold.in", role: "administrator" },
    { name: "Rohit Verma", email: "manager@himalayacold.in", role: "manager" },
    { name: "Neha Gupta", email: "accounts@himalayacold.in", role: "accountant" },
    { name: "Ramesh Yadav", email: "gate@himalayacold.in", role: "gate_operator" },
    { name: "Sunil Kumar", email: "supervisor@himalayacold.in", role: "warehouse_supervisor" },
    { name: "Manoj Singh", email: "loading@himalayacold.in", role: "loading_operator" },
    { name: "Deepak Patel", email: "unloading@himalayacold.in", role: "unloading_operator" },
  ];
  const userRows = [];
  for (const u of userDefs) {
    const [user] = await db
      .insert(s.users)
      .values({ name: u.name, email: u.email, passwordHash, phone: "9876501000", isActive: true })
      .returning();
    await db.insert(s.userRoles).values({ userId: user.id, roleId: roleByCode.get(u.role)!.id });
    userRows.push({ ...user, roleCode: u.role });
  }
  const admin = { id: userRows[0].id, email: userRows[0].email, name: userRows[0].name };
  const manager = { id: userRows[2].id, email: userRows[2].email, name: userRows[2].name };
  const accountant = { id: userRows[3].id, email: userRows[3].email, name: userRows[3].name };
  const loadingOperator = { id: userRows[6].id, email: userRows[6].email, name: userRows[6].name };
  const unloadingOperator = { id: userRows[7].id, email: userRows[7].email, name: userRows[7].name };

  await db.insert(s.companySettings).values({
    id: 1,
    companyName: "Himalaya Cold Storage",
    tagline: "Potato Cold Storage & Warehousing · Since 1998",
    address: "NH-28, Bareilly Road, Nawabganj, Bareilly, Uttar Pradesh 243122",
    phone: "+91 98765 43210",
    email: "accounts@himalayacold.in",
    gstin: "09ABCDE1234F1Z5",
    pan: "ABCDE1234F",
    defaultTaxRate: 0,
  });

  /* ------------------------------ Seasons -------------------------------- */
  const prevStart = addDaysStr(today, -470);
  const prevEnd = addDaysStr(today, -250);
  const currStart = addDaysStr(today, -100);
  const currEnd = addDaysStr(today, 115);
  const yearRange = (start: string) => {
    const y1 = Number(start.slice(0, 4));
    return { name: `${y1}–${String(y1 + 1).slice(2)}`, prefix: `${String(y1).slice(2)}${String(y1 + 1).slice(2)}` };
  };
  const prevY = yearRange(prevStart);
  const currY = yearRange(currStart);
  const [prevSeason, currSeason] = await db
    .insert(s.seasons)
    .values([
      {
        name: prevY.name,
        startDate: prevStart,
        endDate: prevEnd,
        status: "closed",
        bondPrefix: prevY.prefix,
        storageRatePerPacket: 150,
        loadingChargePerPacket: 15,
        unloadingChargePerPacket: 20,
        isCurrent: false,
        notes: "Historical season — fully reconciled and closed.",
      },
      {
        name: currY.name,
        startDate: currStart,
        endDate: currEnd,
        status: "active",
        bondPrefix: currY.prefix,
        storageRatePerPacket: 180,
        loadingChargePerPacket: 18,
        unloadingChargePerPacket: 22,
        isCurrent: true,
        notes: "Current potato storage season.",
      },
    ])
    .returning();
  const prevRate = 150;
  const currRate = 180;

  /* --------------------------- Sheds & chambers -------------------------- */
  const shedSpecs = [
    { code: "A", name: "Shed A — North Block", description: "Primary cold storage block", chambers: [["A1", 600], ["A2", 600], ["A3", 600]], kgPerPacket: 50 },
    { code: "B", name: "Shed B — Central Block", description: "Seed & table potato storage", chambers: [["B1", 560], ["B2", 520], ["B3", 520]], kgPerPacket: 50 },
    { code: "C", name: "Shed C — East Block", description: "Chip-grade potato storage", chambers: [["C1", 420], ["C2", 420], ["C3", 400]], kgPerPacket: 50 },
    { code: "D", name: "Shed D — South Block", description: "Overflow and transit storage", chambers: [["D1", 300], ["D2", 300], ["D3", 300]], kgPerPacket: 50 },
  ];
  const shedRows: Record<string, typeof s.sheds.$inferSelect> = {};
  for (const spec of shedSpecs) {
    const totalPackets = spec.chambers.reduce((a, c) => a + Number(c[1]), 0);
    const [shed] = await db
      .insert(s.sheds)
      .values({ code: spec.code, name: spec.name, description: spec.description, capacityPackets: totalPackets, capacityKg: totalPackets * spec.kgPerPacket })
      .returning();
    shedRows[spec.code] = shed;
    for (const [code, cap] of spec.chambers) {
      const capacityPackets = Number(cap);
      const [chamber] = await db
        .insert(s.chambers)
        .values({
          shedId: shed.id,
          code: String(code),
          name: `Chamber ${code}`,
          capacityPackets,
          capacityKg: capacityPackets * spec.kgPerPacket,
        })
        .returning();
      const per = Math.floor(capacityPackets / 4);
      const perKg = Math.floor((capacityPackets * spec.kgPerPacket) / 4);
      const rows = [
        { floor: "F1", rowLabel: "Row A", capacityPackets: per, capacityKg: perKg },
        { floor: "F1", rowLabel: "Row B", capacityPackets: per, capacityKg: perKg },
        { floor: "F2", rowLabel: "Row A", capacityPackets: per, capacityKg: perKg },
        { floor: "F2", rowLabel: "Row B", capacityPackets: per, capacityKg: perKg },
      ];
      rows[3].capacityPackets += capacityPackets - per * 4;
      rows[3].capacityKg += capacityPackets * spec.kgPerPacket - perKg * 4;
      await db.insert(s.storageLocations).values(rows.map((r) => ({ ...r, chamberId: chamber.id })));
    }
  }

  /* ------------------------------ Farmers -------------------------------- */
  const farmerDefs = [
    ["Rajesh Kumar Singh", "Ram Pal Singh", "Nawabganj", "Bareilly", "243122"],
    ["Suresh Chandra Yadav", "Ram Naresh Yadav", "Bhojipura", "Bareilly", "243122"],
    ["Ram Pal Verma", "Jagannath Verma", "Baheri", "Bareilly", "243201"],
    ["Dinesh Kumar Sharma", "Gopal Sharma", "Faridpur", "Bareilly", "243122"],
    ["Mahendra Pratap Singh", "Karan Singh", "Aonla", "Bareilly", "243301"],
    ["Anil Kumar Gupta", "Ramesh Gupta", "Mirganj", "Bareilly", "243122"],
    ["Mukesh Kumar Yadav", "Har Prasad Yadav", "Fatehganj West", "Bareilly", "243001"],
    ["Rameshwar Dayal", "Badri Prasad", "Shergarh", "Bareilly", "243001"],
    ["Pankaj Kumar Singh", "Omkar Singh", "Ramnagar", "Bareilly", "244601"],
    ["Virendra Singh Chauhan", "Baldev Singh", "Kishanpur", "Bareilly", "243001"],
    ["Sanjay Kumar Mishra", "Shyam Bihari Mishra", "Tilhar", "Shahjahanpur", "242307"],
    ["Jagdish Prasad", "Munshi Lal", "Powayan", "Shahjahanpur", "242401"],
    ["Devendra Kumar", "Raghubir Singh", "Jalalabad", "Shahjahanpur", "242221"],
    ["Sunita Devi", "Ram Autar Singh", "Bisalpur", "Pilibhit", "262001"],
    ["Kamlesh Kumari", "Sohan Lal", "Puranpur", "Pilibhit", "262122"],
    ["Arjun Singh", "Narayan Singh", "Milak", "Rampur", "244901"],
    ["Ravi Shankar Tiwari", "Krishna Dutt Tiwari", "Bilaspur", "Rampur", "244921"],
    ["Om Prakash", "Ganga Ram", "Bisauli", "Budaun", "243720"],
    ["Satendra Kumar", "Yashpal Singh", "Sahaswan", "Budaun", "243638"],
    ["Meena Devi", "Ram Sewak", "Dataganj", "Budaun", "243635"],
    ["Harish Chandra", "Khyali Ram", "Ujhani", "Budaun", "243639"],
    ["Preeti Kumari", "Mahesh Chandra", "Kakrala", "Budaun", "243636"],
  ];
  const bankNames = ["State Bank of India", "Bank of Baroda", "Punjab National Bank", "Baroda UP Bank", "HDFC Bank"];
  const farmerRows: (typeof s.farmers.$inferSelect)[] = [];
  for (let i = 0; i < farmerDefs.length; i++) {
    const [fullName, fatherName, village, district, pin] = farmerDefs[i];
    const farmer = await createFarmer(db, admin, {
      fullName: String(fullName),
      fatherName: String(fatherName),
      mobile: `98765${String(10001 + i).slice(-5)}`.slice(0, 10),
      altMobile: i % 3 === 0 ? `94567${String(20001 + i).slice(-5)}` : null,
      village: String(village),
      postOffice: String(village),
      policeStation: String(village),
      district: String(district),
      state: "Uttar Pradesh",
      pinCode: String(pin),
      address: `House No. ${12 + i}, ${village}, ${district}, Uttar Pradesh`,
      bankName: bankNames[i % bankNames.length],
      accountNumber: `3${String(210000000000 + i * 137311).slice(0, 11)}`,
      ifscCode: ["SBIN0001234", "BARB0NAWABG", "PUNB0123456", "BARB0FATEHG", "HDFC0001234"][i % 5],
      branchName: String(village),
      upiId: `98765${String(10001 + i).slice(-5)}@upi`,
    });
    // Spread historical registration dates for a realistic dashboard.
    if (i < 12) {
      const reg = addDaysStr(today, -(14 - i) * 7);
      await db.update(s.farmers).set({ registrationDate: reg }).where(eq(s.farmers.id, farmer.id));
    }
    farmerRows.push(farmer);
  }
  // Ensure mobile numbers are exactly 10 digits (98 + 8 digits)
  await db.execute(sql`UPDATE farmers SET mobile = '98765' || lpad(id::text, 5, '0') WHERE length(mobile) <> 10`);

  /* ------------------------- Placement helper ---------------------------- */
  type Placement = { shedId: number; chamberId: number; locationId: number | null };
  async function pickPlacement(pc: number, packetWeightKg = 50): Promise<Placement> {
    const chamberRows = await db
      .select({ ch: s.chambers, sh: s.sheds })
      .from(s.chambers)
      .innerJoin(s.sheds, eq(s.chambers.shedId, s.sheds.id))
      .where(and(eq(s.chambers.isActive, true), eq(s.sheds.isActive, true)));
    const occ = await db
      .select({
        chamberId: s.packets.chamberId,
        cnt: sql<number>`count(*)::int`,
        kg: sql<number>`coalesce(sum(${s.packets.weightKg}), 0)::float`,
      })
      .from(s.packets)
      .where(inArray(s.packets.status, IN_STOCK))
      .groupBy(s.packets.chamberId);
    const occMap = new Map(occ.map((o) => [o.chamberId, { cnt: Number(o.cnt), kg: Number(o.kg) }]));
    const candidates = chamberRows
      .map(({ ch, sh }) => {
        const o = occMap.get(ch.id) ?? { cnt: 0, kg: 0 };
        return { ch, sh, freeP: ch.capacityPackets - o.cnt, freeKg: Number(ch.capacityKg) - o.kg };
      })
      .filter((c) => c.freeP >= pc && c.freeKg >= pc * packetWeightKg)
      .sort((a, b) => a.freeP - b.freeP);
    if (!candidates.length) throw new Error(`Seed placement failed: no chamber can hold ${pc} packets`);
    const chosen = candidates[0];

    const locs = await db
      .select()
      .from(s.storageLocations)
      .where(and(eq(s.storageLocations.chamberId, chosen.ch.id), eq(s.storageLocations.isActive, true)));
    const locOcc = await db
      .select({
        locationId: s.packets.locationId,
        cnt: sql<number>`count(*)::int`,
        kg: sql<number>`coalesce(sum(${s.packets.weightKg}), 0)::float`,
      })
      .from(s.packets)
      .where(and(eq(s.packets.chamberId, chosen.ch.id), inArray(s.packets.status, IN_STOCK)))
      .groupBy(s.packets.locationId);
    const locMap = new Map(locOcc.map((o) => [o.locationId, { cnt: Number(o.cnt), kg: Number(o.kg) }]));
    const loc = locs
      .map((l) => {
        const o = locMap.get(l.id) ?? { cnt: 0, kg: 0 };
        return { l, freeP: l.capacityPackets - o.cnt, freeKg: Number(l.capacityKg) - o.kg };
      })
      .filter((c) => c.freeP >= pc && c.freeKg >= pc * packetWeightKg)
      .sort((a, b) => a.freeP - b.freeP)[0];
    return { shedId: chosen.sh.id, chamberId: chosen.ch.id, locationId: loc?.l.id ?? null };
  }

  async function getInvoiceBalance(bondId: number): Promise<number> {
    const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.bondId, bondId)).limit(1);
    return Number(inv?.balanceAmount ?? 0);
  }

  /* ------------------------------ Trucks --------------------------------- */
  const vehicleNumbers = ["UP25 AT 4521", "UP25 CT 8832", "UP25 BT 1094", "UP32 KD 7720", "UP26 AK 3318", "UP25 AT 9901", "UP25 KT 2204", "UP25 BT 5610"];
  const truckOwners = ["Bareilly Roadlines", "Kisan Transport Co.", "Shree Ram Carriers", "Awadh Freight", "Terai Logistics", "Northern Cargo", "Ganga Transport", "Kumaon Roadways"];
  const driverNames = ["Rakesh Singh", "Mohammad Irfan", "Balveer Singh", "Santosh Kumar", "Harpreet Singh", "Jagat Pal", "Nand Kishore", "Vikas Yadav"];
  const driverMobiles = ["9837011223", "9758022341", "9412033452", "9634044563", "9897055674", "9761066785", "9454077896", "9933088907"];
  const driverFor = (i: number) => ({ driverName: driverNames[i % 8], driverMobile: driverMobiles[i % 8] });
  const truckFor = (i: number) => ({ vehicleNumber: vehicleNumbers[i % 8], truckOwner: truckOwners[i % 8] });

  const varieties = ["Kufri Bahar", "Kufri Chipsona-1", "Kufri Pukhraj", "Kufri Jyoti", "Kufri Chipsona-3", "Kufri Badshah", "Kufri Anand", "Kufri Sindhuri"];

  /* ------------------------ Previous (closed) season ---------------------- */
  // Temporarily open the historical season so the same validated bond workflow can create its records.
  await db.update(s.seasons).set({ status: "active" }).where(eq(s.seasons.id, prevSeason.id));
  const prevBondCounts = [200, 180, 220, 160, 240];
  for (let i = 0; i < prevBondCounts.length; i++) {
    const pc = prevBondCounts[i];
    const farmer = farmerRows[(i * 3 + 5) % farmerRows.length];
    const depositDate = addDaysStr(prevStart, 20 + i * 12);
    const loadedDate = addDaysStr(depositDate, 1);
    const releaseDate = addDaysStr(today, -120 + i * 6);
    const placement = await pickPlacement(pc);
    const created = await createBond(db, admin, {
      farmerId: farmer.id,
      seasonId: prevSeason.id,
      variety: varieties[(i + 2) % varieties.length],
      depositDate,
      packetCount: pc,
      packetWeightKg: 50,
      storageRate: prevRate,
      discount: 0,
      advanceAmount: round2(pc * prevRate * 0.3),
      shedId: placement.shedId,
      chamberId: placement.chamberId,
      locationId: placement.locationId,
      remarks: "Historical season bond — reconciled",
    });
    const loadPlacement = await pickPlacement(pc);
    await createLoading(db, loadingOperator, {
      bondId: created.bond.id,
      packetCount: pc,
      packetWeightKg: 50,
      ...loadPlacement,
      ...truckFor(i),
      ...driverFor(i),
      loadingCharges: round2(pc * 15),
      labourCharges: round2(pc * 4),
      labourDetails: "6 labourers · 2.5 hours",
      loadedAt: new Date(`${loadedDate}T10:00:00+05:30`),
      supervisor: "Sunil Kumar",
    });
    const balBefore = await getInvoiceBalance(created.bond.id);
    if (balBefore > 0) {
      await recordPayment(db, accountant, {
        bondId: created.bond.id,
        farmerId: farmer.id,
        amount: balBefore,
        method: i % 2 ? "upi" : "bank_transfer",
        paymentDate: releaseDate,
        notes: `Full settlement before release — ${created.bond.bondNumber}`,
        receiptType: "final_payment",
      });
    }
    await createUnloading(db, unloadingOperator, {
      bondId: created.bond.id,
      packetCount: pc,
      ...truckFor(i + 2),
      ...driverFor(i + 2),
      labourCharges: round2(pc * 8),
      transportCharges: round2(pc * 12),
      labourDetails: "5 labourers · 2 hours",
      supervisor: "Sunil Kumar",
      releaseAuthorizedBy: "Rohit Verma",
      paymentVerified: true,
      releasedAt: new Date(`${releaseDate}T15:00:00+05:30`),
      remarks: "Full release — season closing stock",
    });
    const balAfter = await getInvoiceBalance(created.bond.id);
    if (balAfter > 0) {
      await recordPayment(db, accountant, {
        bondId: created.bond.id,
        farmerId: farmer.id,
        amount: balAfter,
        method: "cash",
        paymentDate: releaseDate,
        notes: `Unloading and handling charges — ${created.bond.bondNumber}`,
        receiptType: "final_payment",
      });
    }
  }
  console.log("[seed] Closed season seeded");
  await db.update(s.seasons).set({ status: "closed" }).where(eq(s.seasons.id, prevSeason.id));

  /* --------------------------- Current season ----------------------------- */
  const currentCounts = [180, 220, 160, 240, 200, 260, 140, 300, 180, 220, 160, 250, 200, 190, 280, 170, 230, 150, 210, 260, 180, 200, 160, 240, 190, 170];
  const releasePlans: Record<number, { date: string; fraction: number }[]> = {
    0: [{ date: addDaysStr(today, -62), fraction: 1 }],
    1: [{ date: addDaysStr(today, -58), fraction: 1 }],
    2: [{ date: addDaysStr(today, -11), fraction: 0.4 }, { date: today, fraction: 0.25 }],
    5: [{ date: addDaysStr(today, -6), fraction: 0.3 }],
    9: [{ date: addDaysStr(today, -4), fraction: 0.3 }],
    14: [{ date: addDaysStr(today, -7), fraction: 0.3 }],
    18: [{ date: addDaysStr(today, -3), fraction: 0.3 }],
    20: [{ date: addDaysStr(today, -2), fraction: 0.25 }],
  };
  const currentBonds: { bond: typeof s.bonds.$inferSelect; farmer: typeof s.farmers.$inferSelect }[] = [];

  for (let i = 0; i < currentCounts.length; i++) {
    const pc = currentCounts[i];
    const farmer = farmerRows[(i * 5 + 1) % farmerRows.length];
    const depositDate = addDaysStr(today, -78 + i * 3); // i=22 -> 12 days ago; 23-25 very recent
    const variety = varieties[i % varieties.length];
    const discount = pc >= 250 ? 500 : 0;
    const storageCharges = round2(pc * currRate);
    const net = round2(storageCharges - discount);
    const isFullyPaid = i === 0 || i === 1;
    const noAdvance = [22, 23, 25].includes(i) || i % 5 === 4;
    const advanceAmount = isFullyPaid ? net : noAdvance ? 0 : round2(net * 0.2);
    const placement = await pickPlacement(pc);
    const created = await createBond(db, admin, {
      farmerId: farmer.id,
      seasonId: currSeason.id,
      variety,
      depositDate,
      packetCount: pc,
      packetWeightKg: 50,
      storageRate: currRate,
      discount,
      advanceAmount,
      advanceMethod: i % 2 ? "upi" : "cash",
      shedId: placement.shedId,
      chamberId: placement.chamberId,
      locationId: placement.locationId,
      remarks: advanceAmount > 0 ? "Advance received at bond registration" : null,
    });
    currentBonds.push({ bond: created.bond, farmer });

    if (i >= 23) continue; // 23, 24, 25 stay pending loading

    const loadedDate = i === 22 ? today : addDaysStr(depositDate, 1);
    const loadedAt = i === 22 ? new Date(`${today}T09:15:00+05:30`) : new Date(`${loadedDate}T10:30:00+05:30`);
    const loadPlacement = await pickPlacement(pc);
    const load = await createLoading(db, loadingOperator, {
      bondId: created.bond.id,
      packetCount: pc,
      packetWeightKg: 50,
      ...loadPlacement,
      ...truckFor(i),
      ...driverFor(i),
      loadingCharges: round2(pc * 18),
      labourCharges: round2(pc * 4),
      labourDetails: `${5 + (i % 4)} labourers · ${2 + (i % 3)} hours`,
      loadedAt,
      supervisor: "Sunil Kumar",
      remarks: i === 22 ? "Today's inbound truck — Kufri Bahar, cold chain checked" : null,
    });
    void load;

    if (isFullyPaid) {
      const bal = await getInvoiceBalance(created.bond.id);
      if (bal > 0) {
        await recordPayment(db, accountant, {
          bondId: created.bond.id,
          farmerId: farmer.id,
          amount: bal,
          method: i === 0 ? "bank_transfer" : "upi",
          paymentDate: loadedDate,
          notes: `Full payment including loading charges — ${created.bond.bondNumber}`,
          receiptType: "final_payment",
        });
      }
    } else if ([3, 6, 10, 13, 16, 19].includes(i)) {
      const bal = await getInvoiceBalance(created.bond.id);
      const payDate = addDaysStr(loadedDate, 2);
      if (bal > 0 && payDate <= today) {
        await recordPayment(db, accountant, {
          bondId: created.bond.id,
          farmerId: farmer.id,
          amount: round2(bal * 0.35),
          method: i % 2 ? "upi" : "cash",
          paymentDate: payDate,
          notes: `Part payment against storage charges — ${created.bond.bondNumber}`,
          receiptType: "other_payment",
        });
      }
    }

    const plans = releasePlans[i] ?? [];
    for (let r = 0; r < plans.length; r++) {
      const plan = plans[r];
      const releasePc = Math.max(1, Math.round(pc * plan.fraction));
      const isToday = plan.date === today;
      const releaseAt = isToday ? new Date(`${today}T11:30:00+05:30`) : new Date(`${plan.date}T15:00:00+05:30`);
      await createUnloading(db, unloadingOperator, {
        bondId: created.bond.id,
        packetCount: releasePc,
        ...truckFor(i + 3 + r),
        ...driverFor(i + 3 + r),
        labourCharges: round2(releasePc * 8),
        transportCharges: round2(releasePc * 12),
        labourDetails: `${4 + (i % 3)} labourers · ${1 + (r % 2)} hours`,
        supervisor: "Sunil Kumar",
        releaseAuthorizedBy: r === 0 || isToday ? "Rohit Verma" : "Aarav Sharma",
        paymentVerified: true,
        releasedAt: releaseAt,
        remarks: isToday
          ? "Today's dispatch — partial release for local mandi"
          : r === 0 && plans.length > 1
            ? "First partial release — seed potato dispatch"
            : null,
      });
      if (isFullyPaid) {
        const balAfter = await getInvoiceBalance(created.bond.id);
        if (balAfter > 0) {
          await recordPayment(db, accountant, {
            bondId: created.bond.id,
            farmerId: farmer.id,
            amount: balAfter,
            method: "cash",
            paymentDate: plan.date,
            notes: `Unloading charges settled — ${created.bond.bondNumber}`,
            receiptType: "final_payment",
          });
        }
      }
    }
  }
  console.log("[seed] Current season seeded");

  /* ---------------------------- Manual gate visits ------------------------ */
  const manualGateTimes = [
    { time: "08:10", status: "inside" as const, purpose: "other", vehicle: "UP25 AT 4521", farmerIdx: 3 },
    { time: "09:40", status: "exited" as const, purpose: "visit", vehicle: "UP25 CT 8832", farmerIdx: 6 },
    { time: "10:05", status: "inside" as const, purpose: "loading", vehicle: "UP26 AK 3318", farmerIdx: 8 },
    { time: "12:20", status: "inside" as const, purpose: "visit", vehicle: "UP25 KT 2204", farmerIdx: 11 },
    { time: "13:05", status: "exited" as const, purpose: "other", vehicle: "UP25 BT 5610", farmerIdx: 2 },
  ];
  for (let g = 0; g < manualGateTimes.length; g++) {
    const mg = manualGateTimes[g];
    const fy = `${String(Number(today.slice(0, 4))).slice(2)}${String(Number(today.slice(0, 4)) + 1).slice(2)}`;
    const gateNumber = await nextNumber(db, `gate:${fy}`, `GATE-${fy}`, 5);
    const [truck] = await db.select().from(s.trucks).where(eq(s.trucks.registrationNumber, mg.vehicle)).limit(1);
    const entryAt = new Date(`${today}T${mg.time}:00+05:30`);
    await db.insert(s.gateEntries).values({
      gateNumber,
      truckId: truck?.id ?? null,
      vehicleNumber: mg.vehicle,
      driverName: driverNames[(g + 2) % 8],
      driverMobile: driverMobiles[(g + 2) % 8],
      purpose: mg.purpose,
      farmerId: farmerRows[mg.farmerIdx].id,
      packetCount: 0,
      securityStaff: "Ramesh Yadav",
      entryAt,
      exitAt: mg.status === "exited" ? new Date(entryAt.getTime() + 45 * 60_000) : null,
      status: mg.status,
      remarks: mg.purpose === "visit" ? "Farmer visit — accounts enquiry" : mg.purpose === "loading" ? "Vehicle waiting for loading bay" : "Vendor visit",
      createdBy: userRows[4].id,
    });
  }

  /* ------------------------------- Loans --------------------------------- */
  const loanSpecs = [
    { farmerIdx: 3, principal: 80000, rate: 12, method: "simple" as const, daysAgo: 55, term: 120, repayments: [{ daysAgo: 30, amount: 15000 }] },
    { farmerIdx: 6, principal: 120000, rate: 10.5, method: "compound_monthly" as const, daysAgo: 80, term: 45, repayments: [{ daysAgo: 40, amount: 20000 }] },
    { farmerIdx: 8, principal: 60000, rate: 14, method: "flat" as const, daysAgo: 35, term: 90, repayments: [] },
    { farmerIdx: 11, principal: 150000, rate: 11, method: "simple" as const, daysAgo: 65, term: 150, repayments: [{ daysAgo: 20, amount: 30000 }] },
    { farmerIdx: 15, principal: 100000, rate: 12.5, method: "compound_monthly" as const, daysAgo: 25, term: 120, repayments: [] },
    { farmerIdx: 19, principal: 90000, rate: 13, method: "simple" as const, daysAgo: 100, term: 60, repayments: [{ daysAgo: 50, amount: 25000 }] },
    { farmerIdx: 21, principal: 50000, rate: 11.5, method: "simple" as const, daysAgo: 70, term: 100, repayments: [] },
  ];
  for (const spec of loanSpecs) {
    const farmer = farmerRows[spec.farmerIdx];
    const disbursementDate = addDaysStr(today, -spec.daysAgo);
    const dueDate = addDaysStr(disbursementDate, spec.term);
    const eligibleBond = currentBonds.find((b) => b.farmer.id === farmer.id && b.bond.receivedPackets > 0)?.bond ?? null;
    const { loan } = await createLoan(db, manager, {
      farmerId: farmer.id,
      bondId: eligibleBond?.id ?? null,
      principalAmount: spec.principal,
      interestRate: spec.rate,
      interestMethod: spec.method,
      disbursementDate,
      dueDate,
      paymentMethod: spec.principal > 100000 ? "bank_transfer" : "cash",
      reference: `Loan against${eligibleBond ? ` bond ${eligibleBond.bondNumber}` : " farmer produce"}`,
      notes: `Working capital for potato crop & storage charges`,
    });
    for (const rp of spec.repayments) {
      await repayLoan(db, accountant, loan.id, {
        amount: rp.amount,
        paymentDate: addDaysStr(today, -rp.daysAgo),
        paymentMethod: "cash",
        notes: "Part repayment received at counter",
      });
    }
    const [fresh] = await db.select().from(s.loans).where(eq(s.loans.id, loan.id));
    const pos = await getLoanPosition(db, fresh, today);
    await db.update(s.loans).set({ status: pos.computedStatus }).where(eq(s.loans.id, loan.id));
  }
  console.log("[seed] Loans seeded");

  /* -------------------------- Workforce & payroll ------------------------- */
  const employeeDefs = [
    ["Ramesh Yadav", "Security Supervisor", "Security", 21000],
    ["Sunil Kumar", "Warehouse Supervisor", "Operations", 28000],
    ["Manoj Singh", "Loading In-charge", "Operations", 19000],
    ["Deepak Patel", "Unloading In-charge", "Operations", 19000],
    ["Neha Gupta", "Senior Accountant", "Accounts", 32000],
    ["Pooja Tiwari", "Billing Assistant", "Accounts", 18000],
    ["Suresh Pal", "Electrician", "Maintenance", 22000],
    ["Anita Sharma", "HR & Admin Executive", "Administration", 24000],
  ];
  const employeeRows: (typeof s.employees.$inferSelect)[] = [];
  for (let i = 0; i < employeeDefs.length; i++) {
    const [fullName, designation, department, salary] = employeeDefs[i];
    const employeeCode = await nextNumber(db, "employee", "EMP", 3);
    const [emp] = await db
      .insert(s.employees)
      .values({
        employeeCode,
        fullName: String(fullName),
        mobile: `98370${String(50001 + i).slice(-5)}`,
        address: "Staff Colony, Cold Storage Campus, Bareilly",
        designation: String(designation),
        department: String(department),
        salary: Number(salary),
        joinDate: addDaysStr(today, -(400 + i * 90)),
      })
      .returning();
    employeeRows.push(emp);
    const attendancePattern = ["present", "present", "present", "half_day", "present", "leave", "present", "absent"];
    await db.insert(s.attendance).values([
      { employeeId: emp.id, date: today, status: attendancePattern[i % attendancePattern.length], notes: null },
      { employeeId: emp.id, date: addDaysStr(today, -1), status: "present", notes: null },
    ]);
  }
  const prevMonth = (() => {
    const [y, m] = currentMonth.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 2, 1));
    return d.toISOString().slice(0, 7);
  })();
  const salaryPaidOn = addDaysStr(`${currentMonth}-01`, 4) <= today ? addDaysStr(`${currentMonth}-01`, 4) : today;
  for (const emp of employeeRows) {
    const amount = emp.salary;
    const [sp] = await db
      .insert(s.salaryPayments)
      .values({ employeeId: emp.id, month: prevMonth, amount, paidOn: salaryPaidOn, paymentMethod: "bank_transfer", notes: `Salary for ${prevMonth}`, createdBy: accountant.id })
      .returning();
    const { recordExpense } = await import("../server/services/core");
    await recordExpense(db, accountant, {
      category: "administrative",
      amount,
      date: salaryPaidOn,
      method: "bank_transfer",
      payee: emp.fullName,
      description: `Salary for ${prevMonth} — ${emp.designation} (${emp.employeeCode})`,
      referenceType: "salary_payment",
      referenceId: sp.id,
    });
  }

  const labourDefs = [
    ["Ramu Lal", "loading", 550],
    ["Shyam Bihari", "loading", 550],
    ["Kallu Ram", "loading", 520],
    ["Pappu Singh", "unloading", 560],
    ["Bhola Prasad", "unloading", 560],
    ["Ravi Kumar", "unloading", 540],
    ["Munna Lal", "general", 500],
    ["Guddu Singh", "general", 500],
  ];
  const labourRows: (typeof s.labour.$inferSelect)[] = [];
  for (let i = 0; i < labourDefs.length; i++) {
    const [fullName, type, wage] = labourDefs[i];
    const labourCode = await nextNumber(db, "labour", "LAB", 3);
    const [lab] = await db
      .insert(s.labour)
      .values({
        labourCode,
        fullName: String(fullName),
        mobile: `90050${String(30001 + i).slice(-5)}`,
        address: "Labour Basti, Nawabganj, Bareilly",
        labourType: String(type),
        dailyWage: Number(wage),
        joinDate: addDaysStr(today, -(200 + i * 30)),
      })
      .returning();
    labourRows.push(lab);
  }
  const { recordExpense } = await import("../server/services/core");
  for (let i = 0; i < labourRows.length; i++) {
    const lab = labourRows[i];
    for (let d = 0; d < 3; d++) {
      const workDate = addDaysStr(today, -(d * 2 + (i % 2)));
      const paid = d > 0 || i % 2 === 0;
      const [rec] = await db
        .insert(s.labourRecords)
        .values({
          labourId: lab.id,
          workDate,
          workType: lab.labourType === "general" ? (d % 2 ? "loading" : "unloading") : lab.labourType,
          wageAmount: lab.dailyWage,
          amountPaid: paid ? lab.dailyWage : 0,
          paidAt: paid ? new Date(`${addDaysStr(workDate, 1)}T18:00:00+05:30`) : null,
          paymentMethod: paid ? "cash" : null,
          remarks: paid ? "Daily wage paid" : "Payment pending",
          createdBy: admin.id,
        })
        .returning();
      if (paid) {
        await recordExpense(db, accountant, {
          category: "labour",
          amount: lab.dailyWage,
          date: addDaysStr(workDate, 1),
          method: "cash",
          payee: lab.fullName,
          description: `${rec.workType === "loading" ? "Loading" : "Unloading"} labour wage — ${lab.labourCode}`,
          referenceType: "labour_payment",
          referenceId: rec.id,
        });
      }
    }
  }
  console.log("[seed] Workforce seeded");

  /* --------------------- Operating expenses & other income ---------------- */
  const monthStart = (delta: number) => {
    const [y, m] = currentMonth.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
  };
  const expenseTemplates: { category: string; base: number; vendor: string; desc: string; every?: number }[] = [
    { category: "electricity", base: 22500, vendor: "UPPCL Commercial", desc: "Cold storage plant electricity charges" },
    { category: "maintenance", base: 10500, vendor: "CoolTech Refrigeration", desc: "Compressor and insulation maintenance" },
    { category: "transport", base: 7200, vendor: "Awadh Freight", desc: "Local potato haulage and dispatch" },
    { category: "administrative", base: 4600, vendor: "Office Supplies & Services", desc: "Printing, stationery, telephone and internet" },
    { category: "equipment", base: 13500, vendor: "Bharat Cold Chain Equipments", desc: "Cold room equipment and safety gear", every: 2 },
    { category: "repairs", base: 8600, vendor: "Sharma Electricals", desc: "Generator, wiring and door repairs", every: 3 },
    { category: "other", base: 1900, vendor: "Miscellaneous", desc: "Fumigation consumables and sundries" },
  ];
  for (let m = 0; m < 6; m++) {
    const month = monthStart(-m);
    const date = m === 0 && today < `${month}-10` ? today : `${month}-10`;
    for (let e = 0; e < expenseTemplates.length; e++) {
      const tpl = expenseTemplates[e];
      if (tpl.every && m % tpl.every !== 0) continue;
      const variance = 1 + ((m * 7 + e * 13) % 17 - 8) / 100;
      await recordExpense(db, accountant, {
        category: tpl.category,
        amount: round2(tpl.base * variance),
        date,
        method: e % 2 ? "bank_transfer" : "cash",
        payee: tpl.vendor,
        description: tpl.desc,
      });
    }
    if (m > 0) {
      const { recordIncome } = await import("../server/services/core");
      await recordIncome(db, accountant, {
        category: "additional_services",
        amount: round2(6500 + m * 1250),
        date: `${month}-15`,
        method: "bank_transfer",
        source: "Cold chain consultancy & grading services",
        description: "Potato grading, sorting and weighing services",
      });
    }
  }
  console.log("[seed] Expenses & income seeded");

  /* ----------------------- Curated notifications -------------------------- */
  await db.delete(s.notifications);
  await notify(db, {
    title: "Welcome to Himalaya Cold Storage ERP",
    message: "Your operations workspace is ready. Use the dashboard to track storage, movements, collections and dues.",
    type: "info",
    link: "/dashboard",
  });
  await notify(db, {
    title: "Bonds pending loading",
    message: "3 registered bonds have not completed inbound loading yet. Assign chambers and complete loading.",
    type: "warning",
    link: "/bonds?status=pending",
  });
  await notify(db, {
    title: "Outstanding payments need follow-up",
    message: "Several farmer invoices are overdue. Open Billing to review pending payments and send reminders.",
    type: "warning",
    link: "/billing",
  });
  await notify(db, {
    title: "Loan accounts require attention",
    message: "Some farmer loans have crossed their repayment date. Review the Loans module for recovery.",
    type: "error",
    link: "/loans",
  });
  await notify(db, {
    title: "Shed occupancy update",
    message: "Best-fit chamber allocation is filling Shed A and B first. Check visual occupancy before the next loading.",
    type: "info",
    link: "/sheds",
  });

  console.log(`[seed] Complete. Demo login: admin@himalayacold.in / ${password}`);
}
