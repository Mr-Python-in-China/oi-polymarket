import { execFileSync } from "node:child_process";

import "dotenv/config";

export default function setup() {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString)
    throw new Error(
      "TEST_DATABASE_URL must point to a dedicated test database",
    );
  const target = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(target.protocol))
    throw new Error("TEST_DATABASE_URL must use PostgreSQL");
  const database = decodeURIComponent(target.pathname.slice(1));
  const development = process.env.DATABASE_URL;
  if (development) {
    const source = new URL(development);
    if (decodeURIComponent(source.pathname.slice(1)) === database)
      throw new Error("Test and development database names must be different");
  }
  execFileSync("pnpm", ["exec", "prisma", "migrate", "reset", "--force"], {
    env: { ...process.env, DATABASE_URL: connectionString },
    stdio: "inherit",
  });
}
