"use client";

import MaterialIcon from "./MaterialIcon";

interface ScrollToTopProps {
  variant?: "home" | "beauty" | "deep-dive";
}

export default function ScrollToTop({ variant = "home" }: ScrollToTopProps) {
  const handleClick = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      onClick={handleClick}
      className={`fixed bottom-8 right-8 w-12 h-12 ${
        variant === "home" ? "bg-primary" : "bg-black"
      } text-white shadow-2xl flex items-center justify-center group z-50 hover:scale-110 transition-transform`}
      aria-label="Scroll to top"
    >
      <MaterialIcon name={variant === "home" ? "expand_less" : "north"} />
    </button>
  );
}
