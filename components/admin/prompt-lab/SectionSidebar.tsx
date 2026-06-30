"use client";

import { selectedKey, type PromptLabSection } from "./types";

interface SectionSidebarProps {
  groups: {
    homeThemes: PromptLabSection[];
    homeCategories: PromptLabSection[];
    beautyThemes: PromptLabSection[];
    beautyCategories: PromptLabSection[];
  };
  selectedSection: PromptLabSection | null;
  onChoose: (section: PromptLabSection) => void;
}

export default function SectionSidebar({
  groups,
  selectedSection,
  onChoose,
}: SectionSidebarProps) {
  const groupList: Array<[string, PromptLabSection[]]> = [
    ["Home Themes", groups.homeThemes],
    ["Home Categories", groups.homeCategories],
    ["Beauty Themes", groups.beautyThemes],
    ["Beauty Categories", groups.beautyCategories],
  ];

  return (
    <aside className="space-y-4">
      {groupList.map(([label, items]) =>
        items.length === 0 ? null : (
          <section key={label} className="border border-gray-200 bg-white">
            <h2 className="border-b border-gray-100 px-4 py-3 text-xs font-body font-semibold uppercase text-gray-500">
              {label}
            </h2>
            <div className="p-2">
              {items.map((section) => {
                const active =
                  selectedSection && selectedKey(section) === selectedKey(selectedSection);
                return (
                  <button
                    type="button"
                    key={selectedKey(section)}
                    data-testid={`section-item-${section.hub}-${section.sectionId}`}
                    onClick={() => onChoose(section)}
                    aria-current={active ? "true" : undefined}
                    className={`w-full px-3 py-2 text-left font-body text-sm transition-colors ${
                      active ? "bg-primary text-white" : "text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <span className="block font-semibold">{section.title}</span>
                    <span
                      className={`mt-0.5 block text-xs ${active ? "text-white/75" : "text-gray-400"}`}
                    >
                      {section.sectionId}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )
      )}
    </aside>
  );
}
