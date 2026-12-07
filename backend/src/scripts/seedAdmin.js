import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ENV } from "../config/env.js";
import { connectDatabase, disconnectDatabase } from "../db/connection.js";
import { User } from "../db/models.js";
import { recordAudit } from "../services/audit.js";

async function main() {
  console.log("\n===== GUARDIAN AI ADMIN BOOTSTRAP =====");
  console.log("This script promotes an existing creator account.");
  console.log("It does not create a new account or change your password.\n");

  const rl = readline.createInterface({ input, output });
  try {
    await connectDatabase(ENV.MONGODB_URI);

    const username = (await rl.question("Enter your existing username: ")).trim();
    const email = (await rl.question("Enter your registered email: ")).trim();

    if (!username || !email) {
      console.log("ERROR: Username and email are required.");
      return;
    }

    const adminCount = await User.countDocuments({ role: "admin" });
    if (adminCount > 0) {
      console.log("ERROR: An administrator already exists.");
      console.log("This one-time bootstrap script cannot create another.");
      return;
    }

    const user = await User.findOne({ username, email });
    if (!user) {
      console.log("ERROR: No account matched both username and email.");
      return;
    }

    if (user.role !== "creator") {
      console.log(`ERROR: Account role is '${user.role}', not 'creator'.`);
      return;
    }

    console.log("\nAccount matched.");
    console.log(`Current role: ${user.role}`);
    console.log("New role: admin");
    console.log("\nType PROMOTE to confirm.");

    const confirmation = (await rl.question("> ")).trim();
    if (confirmation !== "PROMOTE") {
      console.log("Promotion cancelled. No changes made.");
      return;
    }

    const oldRole = user.role;
    user.role = "admin";
    await user.save();

    await recordAudit({
      actorUserId: null,
      action: "bootstrap_admin_promotion",
      entityType: "user",
      entityId: user.id,
      oldValue: { role: oldRole },
      newValue: { role: "admin" },
      evidence: { method: "one-time local CLI bootstrap" },
    });

    console.log("\nSUCCESS: Your existing account is now an administrator.");
    console.log("Your existing login credentials remain unchanged.");
  } finally {
    rl.close();
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

