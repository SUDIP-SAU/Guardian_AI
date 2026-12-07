import { createApp } from "./src/app.js";
import { ENV } from "./src/config/env.js";
import { connectDatabase } from "./src/db/connection.js";

async function start() {
  try {
    await connectDatabase(ENV.MONGODB_URI);
    console.log(`Connected to MongoDB (${ENV.MONGODB_URI})`);

    const app = createApp();
    app.listen(ENV.PORT, () => {
      console.log(`Guardian AI MERN backend listening on http://127.0.0.1:${ENV.PORT}`);
    });
  } catch (err) {
    console.error("Failed to start Guardian AI backend:", err);
    process.exit(1);
  }
}

start();

