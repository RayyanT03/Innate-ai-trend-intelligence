"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import SimplePasswordGate from "@/components/shared/SimplePasswordGate";
import BrandLogo from "@/components/shared/BrandLogo";
import MaterialIcon from "@/components/shared/MaterialIcon";

export default function MainLandingClient() {
  const router = useRouter();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      return;
    }

    router.prefetch("/home");
    router.prefetch("/beauty");
    router.prefetch("/admin");
  }, [router]);

  return (
    <SimplePasswordGate>
      <div className="min-h-screen bg-cream flex flex-col">
        {/* Decorative top rule */}
        <div className="h-[3px] bg-primary" />

        <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 md:py-20">
          {/* Logo */}
          <div className="mb-8 opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.1s_forwards]">
            <BrandLogo size="lg" />
          </div>

          {/* Eyebrow */}
          <p className="text-[10px] uppercase tracking-[0.4em] text-primary/40 font-bold mb-4 opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.2s_forwards]">
            CROSS-INDUSTRY INTELLIGENCE PLATFORM
          </p>

          {/* Title */}
          <h1 className="font-display text-4xl sm:text-5xl md:text-6xl text-primary italic text-center mb-4 opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.3s_forwards]">
            Innate AI Trend Intelligence
          </h1>

          {/* Decorative divider */}
          <div className="flex items-center gap-4 mb-5 opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.35s_forwards]">
            <div className="w-12 h-px bg-primary/20" />
            <div className="w-1.5 h-1.5 bg-primary/30 rotate-45" />
            <div className="w-12 h-px bg-primary/20" />
          </div>

          {/* Subtitle */}
          <p className="text-sm text-gray-500 font-body text-center max-w-md mb-14 opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.4s_forwards]">
            Strategic trend analysis across 20+ industries.
            <br className="hidden sm:block" />
            Powered by curated intelligence and AI-driven insight.
          </p>

          {/* Hero navigation cards — two large + one compact */}
          <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            {/* Home Hub Card */}
            <Link
              href="/home"
              prefetch
              onMouseEnter={() => router.prefetch("/home")}
              onFocus={() => router.prefetch("/home")}
              className="group relative block bg-primary overflow-hidden opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.5s_forwards] transition-all duration-500 ease-out hover:-translate-y-1 hover:shadow-[0_20px_48px_-12px_rgba(10,46,31,0.35)]"
            >
              {/* Warm accent left border */}
              <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-amber-600/60 group-hover:bg-amber-500 transition-colors duration-500" />

              {/* Subtle diagonal texture */}
              <div className="absolute inset-0 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity duration-700" style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 10px, rgba(255,255,255,0.1) 10px, rgba(255,255,255,0.1) 11px)" }} />

              <div className="relative flex items-end justify-between p-6 md:p-7 h-44 md:h-48">
                <div>
                  <p className="text-[8px] uppercase tracking-[0.25em] text-white/25 font-bold mb-3">
                    TECHNOLOGY &middot; FOOD &middot; FASHION &middot; MEDIA
                  </p>
                  <h2 className="font-display text-3xl md:text-4xl text-white italic tracking-tight">
                    Consumer Trends
                  </h2>
                  <p className="text-xs text-white/40 font-body mt-1.5">
                    Consumer &amp; culture signals across industries
                  </p>
                </div>
                <div className="w-8 h-8 border border-white/10 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-300 group-hover:border-white/25 mb-1">
                  <MaterialIcon name="arrow_forward" className="text-sm text-white/60" />
                </div>
              </div>
            </Link>

            {/* Beauty Hub Card */}
            <Link
              href="/beauty"
              prefetch
              onMouseEnter={() => router.prefetch("/beauty")}
              onFocus={() => router.prefetch("/beauty")}
              className="group relative block bg-primary overflow-hidden opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.62s_forwards] transition-all duration-500 ease-out hover:-translate-y-1 hover:shadow-[0_20px_48px_-12px_rgba(10,46,31,0.35)]"
            >
              {/* Warm accent left border */}
              <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-rose-400/50 group-hover:bg-rose-400/80 transition-colors duration-500" />

              {/* Subtle diagonal texture */}
              <div className="absolute inset-0 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity duration-700" style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent, transparent 10px, rgba(255,255,255,0.1) 10px, rgba(255,255,255,0.1) 11px)" }} />

              <div className="relative flex items-end justify-between p-6 md:p-7 h-44 md:h-48">
                <div>
                  <p className="text-[8px] uppercase tracking-[0.25em] text-white/25 font-bold mb-3">
                    FINANCE &middot; WELLNESS &middot; MOBILITY &middot; MARKETS
                  </p>
                  <h2 className="font-display text-3xl md:text-4xl text-white italic tracking-tight">
                    Industry &amp; Markets
                  </h2>
                  <p className="text-xs text-white/40 font-body mt-1.5">
                    Sector trends across global markets
                  </p>
                </div>
                <div className="w-8 h-8 border border-white/10 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-300 group-hover:border-white/25 mb-1">
                  <MaterialIcon name="arrow_forward" className="text-sm text-white/60" />
                </div>
              </div>
            </Link>
          </div>

          {/* Admin Card — compact, below the hero pair */}
          <div className="w-full max-w-4xl opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.74s_forwards]">
            <Link
              href="/admin"
              prefetch
              onMouseEnter={() => router.prefetch("/admin")}
              onFocus={() => router.prefetch("/admin")}
              className="group relative flex items-center justify-between bg-white border border-gray-100 px-7 py-5 transition-all duration-500 ease-out hover:-translate-y-1 hover:shadow-[0_12px_32px_-10px_rgba(10,46,31,0.10)] hover:border-primary/15"
            >
              {/* Top accent line on hover */}
              <div className="absolute top-0 left-0 right-0 h-[2px] bg-primary scale-x-0 group-hover:scale-x-100 transition-transform duration-500 origin-left" />

              <div className="flex items-center gap-5">
                <div className="w-10 h-10 border border-primary/10 flex items-center justify-center group-hover:bg-primary/5 transition-colors duration-300">
                  <MaterialIcon
                    name="admin_panel_settings"
                    className="text-xl text-primary/50 group-hover:text-primary transition-colors duration-300"
                  />
                </div>
                <div>
                  <h2 className="font-display text-lg text-primary italic">
                    Admin
                  </h2>
                  <p className="text-xs text-gray-500 font-body">
                    Dashboard administration &amp; settings
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <p className="text-[9px] uppercase tracking-[0.2em] text-primary/30 font-bold hidden sm:block">
                  GENERATION &middot; SOURCES &middot; CONFIGURATION
                </p>
                <MaterialIcon name="arrow_forward" className="text-sm text-primary/30 group-hover:text-primary/60 transition-colors" />
              </div>
            </Link>
          </div>

          {/* Bottom attribution */}
          <p className="mt-16 text-[9px] uppercase tracking-[0.3em] text-gray-400 font-bold opacity-0 animate-[fadeSlideUp_0.6s_ease-out_0.9s_forwards]">
            INNATE AI TREND INTELLIGENCE &middot; CONFIDENTIAL
          </p>
        </main>

        {/* Bottom rule */}
        <div className="h-px bg-primary/10" />
      </div>

      {/* Keyframe animations */}
      <style jsx>{`
        @keyframes fadeSlideUp {
          from {
            opacity: 0;
            transform: translateY(16px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </SimplePasswordGate>
  );
}
