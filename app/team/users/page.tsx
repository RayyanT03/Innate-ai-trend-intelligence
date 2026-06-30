import Link from "next/link";
import { redirect } from "next/navigation";
import HubAccountBar from "@/components/hubs/HubAccountBar";
import HubUserManagement from "@/components/hubs/HubUserManagement";
import { getHubUserFromServerCookies } from "@/lib/hub-state/server-auth";
import { listHubUsersForAdmin } from "@/lib/hub-state/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function TeamUsersPage() {
  const user = await getHubUserFromServerCookies();
  if (!user) {
    redirect("/login?next=/team/users");
  }

  return (
    <main className="min-h-screen bg-cream text-primary">
      <HubAccountBar user={user} currentPath="/team/users" />
      <div className="border-b border-primary/10 bg-white/55">
        <div className="mx-auto max-w-7xl px-6 py-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/10 bg-primary text-xs font-bold text-white">
                  IA
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-primary/40">
                    Access Control
                  </p>
                  <p className="text-xs text-primary/50">Main hub administration</p>
                </div>
              </div>
              <h1 className="font-display italic text-4xl leading-none md:text-5xl">
                Hub user management
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-6 text-primary/60">
                Create client accounts, reset passwords, and retire access while
                preserving each user&apos;s personal hub branch.
              </p>
            </div>
            <Link
              href="/home"
              className="inline-flex items-center gap-2 self-start rounded-md border border-primary/15 bg-white px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-primary/55 shadow-sm transition hover:border-primary/35 hover:text-primary lg:self-auto"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                arrow_back
              </span>
              Back to hub
            </Link>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 py-8">
        {user.role === "admin" ? (
          <HubUserManagement
            initialUsers={listHubUsersForAdmin()}
            currentUserId={user.id}
          />
        ) : (
          <section className="border border-primary/12 bg-white p-6">
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-primary/45">
              Admin required
            </p>
            <h2 className="mt-1 font-display text-3xl">
              Team management is available to main hub admins only.
            </h2>
          </section>
        )}
      </div>
    </main>
  );
}
