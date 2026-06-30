"use client";

const COMING_SOON_CATEGORIES = [
  "Fragrance (Personal)",
  "Ingredients & Formulation",
  "Packaging & Format",
  "Consumer Mindset",
  "Retail Intelligence",
  "Industry Reports",
  "Product & Format Trends",
];

function ComingSoonCard() {
  return (
    <div className="relative overflow-hidden bg-gray-50 border border-primary/5 aspect-[4/3] max-w-sm">
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
      <div className="absolute inset-0 flex items-end p-6">
        <span className="font-display text-xl text-white/90 tracking-wide">
          Coming Soon
        </span>
      </div>
    </div>
  );
}

export default function BeautyNewSections() {
  return (
    <div className="max-w-7xl mx-auto px-6 py-12 space-y-16">
      {COMING_SOON_CATEGORIES.map((title) => (
        <section key={title}>
          <div className="mb-10 border-b border-gray-200 pb-4">
            <h2 className="font-display text-4xl text-primary">{title}</h2>
          </div>
          <ComingSoonCard />
        </section>
      ))}
    </div>
  );
}
