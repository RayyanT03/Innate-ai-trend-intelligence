interface TimestampBadgeProps {
  text: string;
  className?: string;
}

export default function TimestampBadge({
  text,
  className = "",
}: TimestampBadgeProps) {
  return (
    <span
      className={`text-[9px] uppercase tracking-[0.2em] text-gray-400 flex items-center gap-2 ${className}`}
    >
      {text}
    </span>
  );
}
