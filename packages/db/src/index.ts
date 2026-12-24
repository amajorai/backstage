import { env } from "@backstage/env/server";
import mongoose from "mongoose";

// The driver reconnects by itself, but only after a first connect that worked.
// When that one fails the process ends, so the host starts it again instead of
// leaving it up without a database.
await mongoose.connect(env.DATABASE_URL).catch((error) => {
  console.error("Error connecting to database:", error);
  process.exit(1);
});

const client = mongoose.connection.getClient().db("backstage");

export { client };
