import { defineConfig } from "drizzle-kit";

const databaseUrl = process.env.DATABASE_URL;

export default databaseUrl
  ? defineConfig({
      dialect: "postgresql",
      schema: "./lib/db/schema.ts",
      out: "./drizzle",
      dbCredentials: { url: databaseUrl },
      strict: true,
    })
  : defineConfig({
      dialect: "postgresql",
      driver: "pglite",
      schema: "./lib/db/schema.ts",
      out: "./drizzle",
      dbCredentials: { url: process.env.PGLITE_DATA_DIR ?? ".data/pglite" },
      strict: true,
    });
