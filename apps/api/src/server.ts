import { env } from "./config/index.js";
import { createApp } from "./app.js";

const app = createApp();

app.listen(env.API_PORT, () => {
  console.log(`[api] listening on http://localhost:${env.API_PORT} (${env.NODE_ENV})`);
});
