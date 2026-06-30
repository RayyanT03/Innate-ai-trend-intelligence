"use client";

interface FilterBarProps {
  groups: string[];
  tiers: string[];
  selectedGroup: string;
  selectedTier: string;
  priorityOnly: boolean;
  selectedValidation?: string;
  searchQuery: string;
  sortBy?: string;
  onGroupChange: (group: string) => void;
  onTierChange: (tier: string) => void;
  onPriorityOnlyChange: (value: boolean) => void;
  onValidationChange?: (status: string) => void;
  onSearchChange: (query: string) => void;
  onSortChange?: (sortBy: string) => void;
  onReset?: () => void;
}

export default function FilterBar({
  groups,
  tiers,
  selectedGroup,
  selectedTier,
  priorityOnly,
  selectedValidation,
  searchQuery,
  sortBy,
  onGroupChange,
  onTierChange,
  onPriorityOnlyChange,
  onValidationChange,
  onSearchChange,
  onSortChange,
  onReset,
}: FilterBarProps) {
  const supportsValidation =
    typeof selectedValidation === "string" && typeof onValidationChange === "function";
  const supportsSort = typeof sortBy === "string" && typeof onSortChange === "function";

  return (
    <div className="flex flex-wrap items-center gap-3 mb-6">
      {/* Search */}
      <div className="relative flex-1 min-w-[200px]">
        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-[18px]">
          search
        </span>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search sources..."
          className="w-full pl-9 pr-4 py-2.5 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary"
        />
      </div>

      {/* Group filter */}
      <select
        value={selectedGroup}
        onChange={(e) => onGroupChange(e.target.value)}
        className="px-3 py-2.5 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary bg-white"
      >
        <option value="">All Groups</option>
        {groups.map((g) => (
          <option key={g} value={g}>
            {g.replace(/([A-Z])/g, " $1").trim()}
          </option>
        ))}
      </select>

      {/* Tier filter */}
      <select
        value={selectedTier}
        onChange={(e) => onTierChange(e.target.value)}
        className="px-3 py-2.5 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary bg-white"
      >
        <option value="">All Tiers</option>
        {tiers.map((t) => (
          <option key={t} value={t}>
            {t.replace(/_/g, " ")}
          </option>
        ))}
      </select>

      <label className="inline-flex items-center gap-2 text-sm font-body text-gray-600 px-3 py-2.5 border border-gray-200 bg-white">
        <input
          type="checkbox"
          checked={priorityOnly}
          onChange={(e) => onPriorityOnlyChange(e.target.checked)}
          className="h-4 w-4 accent-primary"
        />
        Priority only
      </label>

      {supportsValidation ? (
        <select
          value={selectedValidation}
          onChange={(e) => onValidationChange(e.target.value)}
          className="px-3 py-2.5 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary bg-white"
        >
          <option value="">All Validation</option>
          <option value="fail">Fail</option>
          <option value="warn">Warn</option>
          <option value="none">None</option>
          <option value="pass">Pass</option>
        </select>
      ) : null}

      {supportsSort ? (
        <select
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value)}
          className="px-3 py-2.5 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary bg-white"
        >
          <option value="default">Sort: Priority & Coverage</option>
        <option value="articles_desc">Sort: Most Articles</option>
          <option value="products_desc">Sort: Most Products</option>
          <option value="validation_worst">Sort: Worst Validation First</option>
          <option value="tier_asc">Sort: Tier</option>
          <option value="name_asc">Sort: Name A-Z</option>
        </select>
      ) : null}

      {onReset ? (
        <button
          type="button"
          onClick={onReset}
          className="px-3 py-2.5 border border-gray-200 text-xs uppercase tracking-wide font-body bg-white hover:border-primary/40"
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}
