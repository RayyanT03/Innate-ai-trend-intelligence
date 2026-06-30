import Link from "next/link";

import { requireAdminPage } from "@/lib/admin-page-auth";

export default async function AgentResearchLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await requireAdminPage();

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(194,152,104,0.18),_transparent_32%),linear-gradient(180deg,_#f6f1e8_0%,_#fbf8f2_48%,_#efe7da_100%)] text-stone-900">
      <header className="border-b border-stone-300/80 bg-[#f7f1e8]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
              Agent Research
            </p>
            <h1 className="font-display text-2xl text-stone-900">
              Retrieval And Reasoning Lab
            </h1>
          </div>
          <nav className="flex flex-wrap items-center gap-2 text-sm">
            <Link
              href="/agent-research"
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700 transition hover:border-stone-400 hover:text-stone-950"
            >
              Overview
            </Link>
            <Link
              href="/agent-research/benchmarks"
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700 transition hover:border-stone-400 hover:text-stone-950"
            >
              Benchmarks
            </Link>
            <Link
              href="/agent-research/engineering"
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700 transition hover:border-stone-400 hover:text-stone-950"
            >
              Engineering Brief
            </Link>
            <Link
              href="/agent-research/playground"
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700 transition hover:border-stone-400 hover:text-stone-950"
            >
              Playground
            </Link>
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
