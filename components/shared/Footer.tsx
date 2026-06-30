import BrandLogo from "./BrandLogo";

interface FooterProps {
  variant?: "home" | "deep-dive" | "beauty";
}

export default function Footer({ variant = "home" }: FooterProps) {
  if (variant === "home") {
    return (
      <footer className="bg-black text-white py-16">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex flex-col md:flex-row justify-between items-center gap-12">
            <div className="flex items-center gap-4">
              <BrandLogo size="md" inverted />
              <div>
                <p className="text-xs font-bold tracking-widest">
                  INNATE AI TREND INTELLIGENCE
                </p>
                <p className="text-[10px] text-gray-500">
                  Confidential / For Internal Distribution Only
                </p>
              </div>
            </div>
            <div className="text-[10px] text-gray-600">
              &copy; 2024 Innate AI. All rights reserved.
            </div>
          </div>
        </div>
      </footer>
    );
  }

  if (variant === "deep-dive") {
    return (
      <footer className="bg-black text-white py-12 border-t border-white/5">
        <div className="max-w-[1400px] mx-auto px-8 flex flex-col md:flex-row justify-between items-center gap-8">
          <div className="flex items-center gap-4">
            <BrandLogo size="sm" inverted />
            <span className="text-[10px] tracking-widest font-medium uppercase text-white/40">
              Internal Insight Hub
            </span>
          </div>
          <p className="text-[10px] text-white/20 uppercase tracking-[0.2em]">
            &copy; 2024 Innate AI Trend Intelligence Report
          </p>
        </div>
      </footer>
    );
  }

  // beauty variant
  return (
    <footer className="bg-white py-16 px-8 border-t border-gray-100">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-12">
        <div className="flex items-center gap-4">
          <div className="w-8 h-8 bg-black flex items-center justify-center">
            <span className="text-white font-black text-sm tracking-tighter">
              IA
            </span>
          </div>
          <div className="text-[10px] tracking-widest uppercase opacity-60 font-black">
            &copy; 2024 Innate AI Trend Hub
          </div>
        </div>
        <div className="flex gap-16 text-[10px] tracking-widest uppercase opacity-60 font-black">
          <span className="pb-1">Trend Archive</span>
          <span className="pb-1">Client Portal</span>
          <span className="pb-1">Privacy Policy</span>
        </div>
      </div>
    </footer>
  );
}
