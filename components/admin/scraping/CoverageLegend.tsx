import { Badge, Expander } from "@/components/admin/ui";
import { COVERAGE_STATUS } from "@/lib/scraping-status";

export default function CoverageLegend() {
  return (
    <Expander label="What do these statuses mean?" icon="help" testId="coverage-legend" className="mb-4">
      <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 pt-2">
        {Object.values(COVERAGE_STATUS).map((status) => (
          <div key={status.label} className="flex items-start gap-2">
            <dt className="shrink-0 pt-0.5">
              <Badge tone={status.tone} dot size="xs">
                {status.label}
              </Badge>
            </dt>
            <dd className="text-xs text-gray-500 font-body leading-relaxed">{status.help}</dd>
          </div>
        ))}
      </dl>
    </Expander>
  );
}
