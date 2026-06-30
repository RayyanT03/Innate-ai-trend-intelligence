import HubTrendCard from "@/components/hubs/HubTrendCard";
import type { HomeTrend, SectionVariant } from "@/types/home";

interface BeautyTrendCardProps {
  trend: HomeTrend;
  variant: SectionVariant;
}

export default function BeautyTrendCard({ trend, variant }: BeautyTrendCardProps) {
  return (
    <HubTrendCard
      trend={trend}
      variant={variant}
      deepDiveCategory="beauty"
    />
  );
}
