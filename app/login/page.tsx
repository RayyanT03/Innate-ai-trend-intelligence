import Link from "next/link";
import HubLoginForm from "@/components/hubs/HubLoginForm";

export const dynamic = "force-dynamic";

function getNextPath(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return "/home";
  }
  return candidate;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const nextPath = getNextPath(params.next);

  return (
    <main className="min-h-screen bg-cream text-primary flex items-center justify-center px-6">
      <div className="w-full max-w-md">
        <Link
          href="/"
          className="inline-block mb-8 text-[10px] uppercase tracking-[0.24em] font-bold text-primary/45 hover:text-primary"
        >
          Innate AI Dashboard
        </Link>
        <h1 className="font-display italic text-4xl mb-2">Hub sign in</h1>
        <p className="text-sm text-primary/55 mb-8">
          Sign in to edit the main hub or manage your personal hub branch.
        </p>
        <HubLoginForm nextPath={nextPath} />
      </div>
    </main>
  );
}
