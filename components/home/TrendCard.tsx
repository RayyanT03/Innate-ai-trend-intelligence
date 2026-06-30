import HubTrendCard from "@/components/hubs/HubTrendCard";
import type { HomeTrend, SectionVariant } from "@/types/home";

interface TrendCardProps {
  trend: HomeTrend;
  variant: SectionVariant;
}

export default function TrendCard({ trend, variant }: TrendCardProps) {
  return (
    <HubTrendCard
      trend={trend}
      variant={variant}
      deepDiveCategory="home"
    />
  );
}
