import dotenv from "dotenv";

// Imported first by server.ts: the function handlers read some settings as they
// load, so `.env` has to be in place before any of them is imported.
dotenv.config({ override: true });
