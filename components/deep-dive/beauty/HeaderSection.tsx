import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";

interface HeaderSectionProps {
  title: string;
}

export default function HeaderSection({ title }: HeaderSectionProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-gray-100 bg-white/80 px-4 py-4 backdrop-blur-md sm:px-8">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="flex items-center gap-2 hover:opacity-80 transition-opacity"
          aria-label={`Innate AI — ${title}`}
        >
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
