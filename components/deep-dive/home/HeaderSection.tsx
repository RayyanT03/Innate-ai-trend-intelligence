import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";

export default function HeaderSection() {
  return (
    <header className="fixed w-full z-50 bg-white/80 backdrop-blur-md border-b border-gray-100 px-8 py-4">
      <div className="max-w-[1400px] mx-auto flex flex-wrap gap-3 justify-between items-center">
        <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <BrandLogo size="sm" />
          <span className="text-[10px] tracking-[0.3em] font-medium uppercase">
            Insights Hub
          </span>
        </Link>
        <div className="flex items-center gap-5 text-[10px] uppercase tracking-[0.25em] font-semibold text-primary/65">
          <Link href="/home" className="hover:text-primary transition-colors">
            Home Hub
          </Link>
          <Link href="/beauty" className="hover:text-primary transition-colors">
            Beauty Hub
          </Link>
        </div>
      </div>
    </header>
  );
}
