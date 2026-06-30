"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import PasswordGate from "@/components/admin/PasswordGate";

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

interface NavGroup {
  title: string | null;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: null,
    items: [{ href: "/admin", label: "Dashboard", icon: "dashboard" }],
  },
  {
    title: "Content & Prompts",
    items: [
      { href: "/admin/prompts?category=home", label: "Prompt Lab (Home)", icon: "home" },
      { href: "/admin/prompts?category=beauty", label: "Prompt Lab (Beauty)", icon: "spa" },
      { href: "/admin/prompts/shared", label: "Shared Prompts", icon: "hub" },
    ],
  },
  {
    title: "Data Collection",
    items: [{ href: "/admin/scraping", label: "Scraping Sources", icon: "cloud_download" }],
  },
  {
    title: "Testing",
    items: [
      { href: "/admin/llm-tests", label: "LLM Tests", icon: "science" },
      { href: "/admin/llm-tests/playground", label: "Playground", icon: "terminal" },
    ],
  },
];

function isActiveNavItem(
  pathname: string,
  categoryParam: string | null,
  href: string
): boolean {
  if (href === "/admin") return pathname === "/admin";
  if (href === "/admin/prompts/shared") return pathname === "/admin/prompts/shared";
  if (href.startsWith("/admin/prompts")) {
    if (pathname !== "/admin/prompts") return false;
    return href.includes(`category=${categoryParam || "home"}`);
  }
  if (href === "/admin/llm-tests/playground") {
    return pathname.startsWith("/admin/llm-tests/playground");
  }
  if (href === "/admin/llm-tests") {
    return (
      pathname.startsWith("/admin/llm-tests") &&
      !pathname.startsWith("/admin/llm-tests/playground")
    );
  }
  if (href === "/admin/scraping") return pathname.startsWith("/admin/scraping");
  return pathname === href;
}

function SidebarNav({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const categoryParam = searchParams.get("category");

  return (
    <nav className="flex-1 p-4 space-y-5 overflow-y-auto">
      {NAV_GROUPS.map((group) => (
        <div key={group.title ?? "overview"}>
          {group.title && (
            <p className="px-3 mb-1.5 text-[11px] uppercase tracking-wider text-white/40 font-body">
              {group.title}
            </p>
          )}
          <div className="space-y-1">
            {group.items.map((item) => {
              const active = isActiveNavItem(pathname, categoryParam, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 px-3 py-2.5 text-sm font-body transition-colors ${
                    active
                      ? "bg-white/15 text-white"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <PasswordGate>
      <div className="flex min-h-screen bg-cream">
        {/* Sidebar */}
        <aside
          role={mobileNavOpen ? "dialog" : undefined}
          aria-modal={mobileNavOpen ? "true" : undefined}
          aria-label="Admin navigation"
          className={`fixed inset-y-0 left-0 z-40 w-64 bg-primary text-white flex flex-col shrink-0 transform transition-transform duration-200 md:static md:translate-x-0 ${
            mobileNavOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* Logo */}
          <div className="p-6 border-b border-white/10">
            <Link
              href="/admin"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center gap-3"
            >
              <div className="w-10 h-10 bg-white flex items-center justify-center">
                <span className="text-primary font-display text-xl font-bold">
                  IA
                </span>
              </div>
              <div>
                <p className="font-display text-sm font-semibold">Innate AI</p>
                <p className="text-[11px] text-white/60 font-body">
                  Admin Panel
                </p>
              </div>
            </Link>
          </div>

          {/* Navigation */}
          <Suspense
            fallback={<nav className="flex-1 p-4" aria-hidden />}
          >
            <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
          </Suspense>

          {/* Footer */}
          <div className="p-4 border-t border-white/10">
            <Link
              href="/"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center gap-2 text-white/50 hover:text-white text-sm font-body transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">
                arrow_back
              </span>
              Back to Site
            </Link>
          </div>
        </aside>

        {mobileNavOpen && (
          <button
            type="button"
            aria-label="Close admin navigation"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-30 bg-black/35 md:hidden"
          />
        )}

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="md:hidden sticky top-0 z-20 flex items-center justify-between bg-cream border-b border-gray-200 px-4 py-3">
            <button
              type="button"
              aria-label="Open admin navigation"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex items-center gap-1.5 border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-body uppercase tracking-wide text-primary"
            >
              <span className="material-symbols-outlined text-[16px]">menu</span>
              Menu
            </button>
            <Link href="/admin" className="font-display text-sm text-primary">
              Innate Admin
            </Link>
          </header>
          <main className="flex-1 bg-cream p-4 md:p-8 overflow-auto">{children}</main>
        </div>
      </div>
    </PasswordGate>
  );
}
