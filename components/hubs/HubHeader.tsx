import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";

interface HubHeaderProps {
  title: string;
  secondaryLabel: string;
}

export default function HubHeader({ title, secondaryLabel }: HubHeaderProps) {
  return (
    <header className="pt-12 pb-8 flex flex-col items-center overflow-hidden">
      <Link href="/" className="mb-8 shadow-sm hover:opacity-80 transition-opacity">
        <BrandLogo size="lg" />
      </Link>
      <h1 className="font-display text-3xl sm:text-5xl md:text-6xl text-center px-4 tracking-tight text-primary italic mb-4">
        {title}
      </h1>
      <div className="hidden md:flex items-center gap-6 text-[10px] uppercase tracking-[0.3em] font-medium text-gray-500">
        <span>Internal Insight Hub</span>
        <span className="w-1 h-1 bg-gray-300 rounded-full"></span>
        <span>{secondaryLabel}</span>
      </div>
      <p className="md:hidden text-[10px] uppercase tracking-[0.3em] font-medium text-gray-500">
        {secondaryLabel}
      </p>
    </header>
  );
}
