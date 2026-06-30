import { closeHubStateDb } from "@/lib/hub-state/db";
import { upsertHubUser, type HubUserRole } from "@/lib/hub-state/auth";

async function main() {
  const email = process.env.HUB_USER_EMAIL;
  const password = process.env.HUB_USER_PASSWORD;
  const name = process.env.HUB_USER_NAME;
  const role = (process.env.HUB_USER_ROLE || "member") as HubUserRole;
  const branchSource = process.env.HUB_USER_BRANCH_SOURCE || "main";

  if (!email || !password) {
    throw new Error("Set HUB_USER_EMAIL and HUB_USER_PASSWORD");
  }
  if (role !== "admin" && role !== "member") {
    throw new Error("HUB_USER_ROLE must be admin or member");
  }

  const user = await upsertHubUser({
    email,
    password,
    name,
    role,
    branchSource,
  });
  console.log(`Hub user ready: ${user.email} (${user.role}, branch ${user.branchSource})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeHubStateDb());
