import prisma from "../app/db.server";
import { assertTestDatabase } from "./globalSetup";

export const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);

// Empties the tables the statistics modules write. The bundle discount list
// is reset to the names the migration seeds.
export async function resetStatistics(): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL ?? "");
  await prisma.$executeRawUnsafe(
    'TRUNCATE "UpsellOrderLine", "UpsellOrder", "UpsellSyncRun", "BundleDiscountName", "FxRate", "ErrorLog", "Shop" CASCADE',
  );
  await prisma.bundleDiscountName.createMany({
    data: ["ARTDUO", "GYMDUO", "JUNGLEDUO", "KISSENDUO", "CUSHIONDUO"].map(
      (name) => ({ name }),
    ),
  });
}

export { prisma };
