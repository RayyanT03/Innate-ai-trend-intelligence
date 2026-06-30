interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  inverted?: boolean;
}

const sizeMap = {
  sm: { container: "w-8 h-8", text: "text-sm" },
  md: { container: "w-10 h-10", text: "text-xl" },
  lg: { container: "w-16 h-16", text: "text-2xl" },
};

export default function BrandLogo({ size = "md", inverted = false }: BrandLogoProps) {
  const s = sizeMap[size];
  return (
    <div
      className={`${s.container} ${inverted ? "bg-white" : "bg-black"} flex items-center justify-center`}
    >
      <span
        className={`${inverted ? "text-black" : "text-white"} font-display ${s.text} font-bold`}
      >
        IA
      </span>
    </div>
  );
}
