import MaterialIcon from "./MaterialIcon";

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  onEditCards?: () => void;
  onEditPrompt?: () => void;
  onHistorical?: () => void;
  onRegenerate?: () => void;
  isRegenerating?: boolean;
  historicalLabel?: string;
  /** Override the "Regenerate" button label (e.g., "Refresh") */
  regenerateLabel?: string;
  /** For deep-dive pages: right-side timestamp */
  timestamp?: string;
  /** Border style variant */
  borderColor?: string;
}

export default function SectionHeader({
  title,
  subtitle,
  onEditCards,
  onEditPrompt,
  onHistorical,
  onRegenerate,
  isRegenerating = false,
  historicalLabel = "Historical Trends",
  regenerateLabel,
  timestamp,
  borderColor = "border-gray-200",
}: SectionHeaderProps) {
  return (
    <div
      className={`mb-10 border-b ${borderColor} pb-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between`}
    >
      <div>
        <h2 className="font-display text-4xl text-primary">{title}</h2>
        {subtitle && (
          <p className="text-[11px] text-gray-400 uppercase tracking-widest mt-1">
            {subtitle}
          </p>
        )}
      </div>
      <div className="w-full sm:w-auto flex flex-wrap items-center gap-3 sm:gap-4 sm:justify-end">
        {timestamp && (
          <span className="text-[9px] uppercase tracking-[0.2em] text-gray-400 flex items-center gap-2 w-full sm:w-auto">
            {timestamp}
          </span>
        )}
        {onRegenerate && (
          <button
            onClick={onRegenerate}
            disabled={isRegenerating}
            className="flex items-center gap-1.5 text-gray-400 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest disabled:opacity-50 whitespace-nowrap"
            title="Regenerate this section"
          >
            <MaterialIcon
              name="refresh"
              className={`text-lg ${isRegenerating ? "animate-spin" : ""}`}
            />
            {isRegenerating
              ? `${regenerateLabel || "Regenerat"}ing...`
              : regenerateLabel || "Regenerate"}
          </button>
        )}
        {onRegenerate && (onEditCards || onEditPrompt) && (
          <div className="hidden sm:block w-px h-4 bg-gray-200" />
        )}
        {onEditCards && (
          <button
            onClick={onEditCards}
            className="flex items-center gap-1.5 text-primary/60 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
          >
            <MaterialIcon name="edit_note" className="text-lg" /> Edit Cards
          </button>
        )}
        {onEditPrompt && (
          <button
            onClick={onEditPrompt}
            className="flex items-center gap-1.5 text-primary/60 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
          >
            <MaterialIcon name="tune" className="text-lg" /> Edit Prompt
          </button>
        )}
        {onHistorical && (
          <>
            <div className="hidden sm:block w-px h-4 bg-gray-200" />
            <button
              onClick={onHistorical}
              className="flex items-center gap-1.5 text-primary hover:underline transition-all text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
            >
              <MaterialIcon name="archive" className="text-lg" />{" "}
              {historicalLabel}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
