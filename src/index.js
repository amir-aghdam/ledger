import { config } from "./config.js";
import { openDb } from "./db.js";
import { createServer } from "./server.js";

openDb();
const app = createServer();
app.listen(config.port, () => {
  console.log(`finance-tracker listening on http://localhost:${config.port} (env=${config.tellerEnv})`);
});
