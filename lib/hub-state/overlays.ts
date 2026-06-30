import { getHubStateDb } from "@/lib/hub-state/db";
import type {
  CardPool,
  CardStatus,
  HomeData,
  HomeTrend,
  HomeTrendSection,
  ManagedCard,
} from "@/types/home";

export type HubOverlayCategory = "home" | "beauty";
type OverlayStatus = Extract<CardStatus, "promoted" | "hidden">;

interface OverlayRow {
  user_id: string;
  hub: HubOverlayCategory;
  section_id: string;
  card_id: string;
  status_override: OverlayStatus | null;
  edited_fields_json: string | null;
  base_card_json: string;
  created_at: string;
  updated_at: string;
}

interface ParsedOverlay {
  userId: string;
  hub: HubOverlayCategory;
  sectionId: string;
  cardId: string;
  statusOverride: OverlayStatus | null;
  editedFields: Partial<HomeTrend>;
  baseCard: ManagedCard;
}

interface SectionOrderRow {
  user_id: string;
  hub: HubOverlayCategory;
  section_id: string;
  card_order_json: string;
  created_at: string;
  updated_at: string;
}

const EDITABLE_TREND_FIELDS = [
  "title",
  "description",
  "source",
  "imageUrl",
  "imageAlt",
  "badge",
  "quote",
  "sourceUrl",
  "sourceVerifiedAt",
  "citationUrls",
  "citationMetadata",
  "alternativeImages",
  "imagePinned",
  "whyItMatters",
  "retailerLens",
  "horizon",
  "confidence",
  "proofSummary",
  "notesForDeepDive",
  "rankWithinCategory",
] as const satisfies readonly (keyof HomeTrend)[];

function overlayKey(sectionId: string, cardId: string): string {
  return `${sectionId}:${cardId}`;
}

function cardOrderKey(card: Pick<HomeTrend, "cardId" | "slug" | "title">): string | null {
  return card.cardId || card.slug || card.title || null;
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function parseOverlay(row: OverlayRow): ParsedOverlay {
  return {
    userId: row.user_id,
    hub: row.hub,
    sectionId: row.section_id,
    cardId: row.card_id,
    statusOverride: row.status_override,
    editedFields: parseJson<Partial<HomeTrend>>(row.edited_fields_json, {}),
    baseCard: parseJson<ManagedCard>(row.base_card_json, {
      cardId: row.card_id,
      title: "",
      description: "",
      source: "",
      imageUrl: "",
      imageAlt: "",
      slug: row.card_id,
      status: "promoted",
      addedAt: row.created_at,
      refreshBatchId: "personal-overlay",
      refreshType: "seed",
    }),
  };
}

function getOverlayRows(
  userId: string,
  hub: HubOverlayCategory
): ParsedOverlay[] {
  const rows = getHubStateDb()
    .prepare(
      `SELECT * FROM user_card_overlays
       WHERE user_id = ? AND hub = ?`
    )
    .all(userId, hub) as OverlayRow[];
  return rows.map(parseOverlay);
}

function getSectionOverlays(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string
): ParsedOverlay[] {
  const rows = getHubStateDb()
    .prepare(
      `SELECT * FROM user_card_overlays
       WHERE user_id = ? AND hub = ? AND section_id = ?`
    )
    .all(userId, hub, sectionId) as OverlayRow[];
  return rows.map(parseOverlay);
}

function parseSectionOrder(row: SectionOrderRow): string[] {
  const parsed = parseJson<unknown>(row.card_order_json, []);
  return Array.isArray(parsed)
    ? parsed.filter((value): value is string => typeof value === "string" && value.length > 0)
    : [];
}

function getSectionOrder(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string
): string[] {
  const row = getHubStateDb()
    .prepare(
      `SELECT * FROM user_section_order
       WHERE user_id = ? AND hub = ? AND section_id = ?`
    )
    .get(userId, hub, sectionId) as SectionOrderRow | undefined;
  return row ? parseSectionOrder(row) : [];
}

function getSectionOrderMap(
  userId: string,
  hub: HubOverlayCategory
): Map<string, string[]> {
  const rows = getHubStateDb()
    .prepare(
      `SELECT * FROM user_section_order
       WHERE user_id = ? AND hub = ?`
    )
    .all(userId, hub) as SectionOrderRow[];
  return new Map(
    rows.map((row) => [row.section_id, parseSectionOrder(row)])
  );
}

function hasFieldValue(value: unknown): boolean {
  return value !== undefined;
}

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function diffEditableTrendFields(
  base: HomeTrend,
  updated: HomeTrend
): Partial<HomeTrend> {
  const diff: Partial<HomeTrend> = {};
  for (const field of EDITABLE_TREND_FIELDS) {
    const updatedValue = updated[field];
    if (!hasFieldValue(updatedValue)) continue;
    if (!jsonEqual(base[field], updatedValue)) {
      (diff as Record<string, unknown>)[field] = updatedValue;
    }
  }
  return diff;
}

function mergeOverlayIntoCard(
  baseCard: ManagedCard,
  overlay: ParsedOverlay
): ManagedCard {
  const personalizedFields = Object.keys(overlay.editedFields);
  const next: ManagedCard = {
    ...baseCard,
    ...overlay.editedFields,
    cardId: baseCard.cardId,
    status: overlay.statusOverride || baseCard.status,
    addedAt: baseCard.addedAt,
    refreshBatchId: baseCard.refreshBatchId,
    refreshType: baseCard.refreshType,
    hasPersonalizedOverlay:
      personalizedFields.length > 0 || Boolean(overlay.statusOverride),
    personalizedFields,
  };

  if (
    personalizedFields.includes("imageUrl") &&
    overlay.editedFields.imageUrl !== baseCard.imageUrl
  ) {
    next.mainImageUrl = baseCard.imageUrl;
  }

  return next;
}

function applySavedOrder<T extends Pick<HomeTrend, "cardId" | "slug" | "title">>(
  items: T[],
  savedOrder: string[]
): T[] {
  if (savedOrder.length === 0 || items.length <= 1) return items;

  const orderIndex = new Map(savedOrder.map((key, index) => [key, index]));
  const originalIndex = new Map(items.map((item, index) => [item, index]));
  return items.slice().sort((a, b) => {
    const aKey = cardOrderKey(a);
    const bKey = cardOrderKey(b);
    const aIndex = aKey ? orderIndex.get(aKey) : undefined;
    const bIndex = bKey ? orderIndex.get(bKey) : undefined;
    if (aIndex !== undefined || bIndex !== undefined) {
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      if (aIndex !== bIndex) return aIndex - bIndex;
    }
    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  });
}

export function applyUserOverlaysToPool(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string,
  pool: CardPool
): CardPool {
  const overlays = getSectionOverlays(userId, hub, sectionId);
  const savedOrder = getSectionOrder(userId, hub, sectionId);
  if (overlays.length === 0 && savedOrder.length === 0) return pool;

  const overlayByCardId = new Map(overlays.map((overlay) => [overlay.cardId, overlay]));
  const seenCardIds = new Set<string>();
  const cards = pool.cards.map((card) => {
    const overlay = overlayByCardId.get(card.cardId);
    if (!overlay) return card;
    seenCardIds.add(card.cardId);
    return mergeOverlayIntoCard(card, overlay);
  });

  for (const overlay of overlays) {
    if (seenCardIds.has(overlay.cardId)) continue;
    if (overlay.statusOverride === "hidden") continue;
    cards.push(mergeOverlayIntoCard(overlay.baseCard, overlay));
  }

  return { ...pool, cards: applySavedOrder(cards, savedOrder) };
}

export function applyUserOverlaysToSections(
  userId: string | null | undefined,
  hub: HubOverlayCategory,
  sections: HomeData
): HomeData {
  if (!userId) return sections;
  const overlays = getOverlayRows(userId, hub);
  const orderBySection = getSectionOrderMap(userId, hub);
  if (overlays.length === 0 && orderBySection.size === 0) return sections;

  const overlayByKey = new Map(
    overlays.map((overlay) => [
      overlayKey(overlay.sectionId, overlay.cardId),
      overlay,
    ])
  );
  const seenKeys = new Set<string>();

  return sections.map((section) => {
    const trends = section.trends
      .map((trend) => {
        const cardId = trend.cardId;
        if (!cardId) return trend;
        const key = overlayKey(section.id, cardId);
        const overlay = overlayByKey.get(key);
        if (!overlay) return trend;
        seenKeys.add(key);
        if (overlay.statusOverride === "hidden") return null;
        return mergeOverlayIntoCard(trend as ManagedCard, overlay);
      })
      .filter((trend): trend is HomeTrend => Boolean(trend));

    for (const overlay of overlays) {
      const key = overlayKey(overlay.sectionId, overlay.cardId);
      if (overlay.sectionId !== section.id || seenKeys.has(key)) continue;
      if (overlay.statusOverride === "hidden") continue;
      const restored = mergeOverlayIntoCard(overlay.baseCard, overlay);
      if (restored.status === "promoted") {
        trends.push(restored);
      }
    }

    return {
      ...section,
      trends: applySavedOrder(trends, orderBySection.get(section.id) || []),
    };
  });
}

export function savePersonalCardAction(args: {
  userId: string;
  hub: HubOverlayCategory;
  sectionId: string;
  card: ManagedCard;
  action: "promote" | "hide" | "delete";
}): void {
  const statusOverride: OverlayStatus =
    args.action === "promote" ? "promoted" : "hidden";
  upsertOverlay({
    userId: args.userId,
    hub: args.hub,
    sectionId: args.sectionId,
    cardId: args.card.cardId,
    statusOverride,
    editedFields: undefined,
    baseCard: args.card,
    preserveExistingFields: true,
  });
}

/**
 * Unhide a card a member previously hid: clear their personal `hidden` status
 * override so the card returns to the shared reserve (and becomes a remix
 * candidate again). Any personal field edits are preserved; if the overlay
 * carried only the hidden status, the row is removed entirely.
 */
export function unhidePersonalCard(args: {
  userId: string;
  hub: HubOverlayCategory;
  sectionId: string;
  cardId: string;
}): void {
  const db = getHubStateDb();
  const existing = db
    .prepare(
      `SELECT * FROM user_card_overlays
       WHERE user_id = ? AND hub = ? AND section_id = ? AND card_id = ?`
    )
    .get(args.userId, args.hub, args.sectionId, args.cardId) as
    | OverlayRow
    | undefined;
  if (!existing) return;

  const overlay = parseOverlay(existing);
  if (overlay.statusOverride !== "hidden") return;

  const hasEditedFields = Object.keys(overlay.editedFields).length > 0;
  if (!hasEditedFields) {
    db.prepare(
      `DELETE FROM user_card_overlays
       WHERE user_id = ? AND hub = ? AND section_id = ? AND card_id = ?`
    ).run(args.userId, args.hub, args.sectionId, args.cardId);
    return;
  }

  db.prepare(
    `UPDATE user_card_overlays
       SET status_override = NULL, updated_at = ?
       WHERE user_id = ? AND hub = ? AND section_id = ? AND card_id = ?`
  ).run(
    new Date().toISOString(),
    args.userId,
    args.hub,
    args.sectionId,
    args.cardId
  );
}

export function savePersonalSectionEdits(args: {
  userId: string;
  hub: HubOverlayCategory;
  section: HomeTrendSection;
  basePool: CardPool;
}): void {
  const baseByCardId = new Map(args.basePool.cards.map((card) => [card.cardId, card]));
  const baseBySlug = new Map(args.basePool.cards.map((card) => [card.slug, card]));
  const personalByCardId = new Map(
    getSectionOverlays(args.userId, args.hub, args.section.id).map(
      (overlay) => [overlay.cardId, overlay]
    )
  );
  const now = new Date().toISOString();

  const editedCardIds = new Set(
    args.section.trends
      .map((trend) => trend.cardId)
      .filter((cardId): cardId is string => Boolean(cardId))
  );
  const editedSlugs = new Set(
    args.section.trends
      .map((trend) => trend.slug)
      .filter((slug): slug is string => Boolean(slug))
  );

  const transaction = getHubStateDb().transaction(() => {
    for (const trend of args.section.trends) {
      const base =
        (trend.cardId ? baseByCardId.get(trend.cardId) : undefined) ||
        baseBySlug.get(trend.slug);
      if (!base) {
        if (!trend.cardId) continue;
        const existingPersonal = personalByCardId.get(trend.cardId);
        const baseCard =
          existingPersonal?.baseCard ||
          ({
            ...trend,
            cardId: trend.cardId,
            status: "promoted",
            addedAt: trend.addedAt || now,
            refreshBatchId: "personal-manual",
            refreshType: "seed",
          } satisfies ManagedCard);
        const editedFields = diffEditableTrendFields(baseCard, trend);

        upsertOverlay({
          userId: args.userId,
          hub: args.hub,
          sectionId: args.section.id,
          cardId: trend.cardId,
          statusOverride: "promoted",
          editedFields,
          baseCard,
          preserveExistingStatus: false,
        });
        continue;
      }

      const editedFields = diffEditableTrendFields(base, trend);
      upsertOverlay({
        userId: args.userId,
        hub: args.hub,
        sectionId: args.section.id,
        cardId: base.cardId,
        statusOverride: undefined,
        editedFields,
        baseCard: base,
        preserveExistingStatus: true,
        deleteIfEmpty: true,
      });
    }

    // Persist removals: any card the member dropped in edit mode becomes a
    // personal "hidden" override so it stays gone on reload. Without this the
    // shared base-pool card (or the member's own added card) reappears, which
    // looks like "delete doesn't work". Base-pool promoted cards and the
    // member's personal-only cards are both covered.
    const handledRemovals = new Set<string>();
    for (const base of args.basePool.cards) {
      if (base.status !== "promoted") continue;
      if (editedCardIds.has(base.cardId) || editedSlugs.has(base.slug)) continue;
      upsertOverlay({
        userId: args.userId,
        hub: args.hub,
        sectionId: args.section.id,
        cardId: base.cardId,
        statusOverride: "hidden",
        baseCard: base,
        preserveExistingFields: true,
      });
      handledRemovals.add(base.cardId);
    }
    for (const [cardId, overlay] of personalByCardId) {
      if (handledRemovals.has(cardId) || editedCardIds.has(cardId)) continue;
      if (overlay.statusOverride === "hidden") continue;
      upsertOverlay({
        userId: args.userId,
        hub: args.hub,
        sectionId: args.section.id,
        cardId,
        statusOverride: "hidden",
        baseCard: overlay.baseCard,
        preserveExistingFields: true,
      });
    }

    savePersonalSectionOrder({
      userId: args.userId,
      hub: args.hub,
      sectionId: args.section.id,
      cardOrder: args.section.trends
        .map(cardOrderKey)
        .filter((key): key is string => Boolean(key)),
      now,
    });
  });
  transaction();
}

function savePersonalSectionOrder(args: {
  userId: string;
  hub: HubOverlayCategory;
  sectionId: string;
  cardOrder: string[];
  now: string;
}): void {
  const db = getHubStateDb();
  if (args.cardOrder.length === 0) {
    db.prepare(
      `DELETE FROM user_section_order
       WHERE user_id = ? AND hub = ? AND section_id = ?`
    ).run(args.userId, args.hub, args.sectionId);
    return;
  }

  const existing = db
    .prepare(
      `SELECT * FROM user_section_order
       WHERE user_id = ? AND hub = ? AND section_id = ?`
    )
    .get(args.userId, args.hub, args.sectionId) as
    | SectionOrderRow
    | undefined;

  db.prepare(
    `INSERT INTO user_section_order (
      user_id, hub, section_id, card_order_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, hub, section_id) DO UPDATE SET
      card_order_json = excluded.card_order_json,
      updated_at = excluded.updated_at`
  ).run(
    args.userId,
    args.hub,
    args.sectionId,
    JSON.stringify(args.cardOrder),
    existing?.created_at || args.now,
    args.now
  );
}

function upsertOverlay(args: {
  userId: string;
  hub: HubOverlayCategory;
  sectionId: string;
  cardId: string;
  statusOverride?: OverlayStatus | null;
  editedFields?: Partial<HomeTrend>;
  baseCard: ManagedCard;
  preserveExistingStatus?: boolean;
  preserveExistingFields?: boolean;
  deleteIfEmpty?: boolean;
}): void {
  const existing = getHubStateDb()
    .prepare(
      `SELECT * FROM user_card_overlays
       WHERE user_id = ? AND hub = ? AND section_id = ? AND card_id = ?`
    )
    .get(args.userId, args.hub, args.sectionId, args.cardId) as
    | OverlayRow
    | undefined;

  const existingOverlay = existing ? parseOverlay(existing) : null;
  const nextStatus = args.preserveExistingStatus
    ? existingOverlay?.statusOverride || null
    : args.statusOverride ?? existingOverlay?.statusOverride ?? null;
  const nextFields = args.preserveExistingFields
    ? existingOverlay?.editedFields || {}
    : args.editedFields ?? existingOverlay?.editedFields ?? {};
  const hasEditedFields = Object.keys(nextFields).length > 0;

  if (args.deleteIfEmpty && !nextStatus && !hasEditedFields) {
    getHubStateDb()
      .prepare(
        `DELETE FROM user_card_overlays
         WHERE user_id = ? AND hub = ? AND section_id = ? AND card_id = ?`
      )
      .run(args.userId, args.hub, args.sectionId, args.cardId);
    return;
  }

  const now = new Date().toISOString();
  getHubStateDb()
    .prepare(
      `INSERT INTO user_card_overlays (
        user_id, hub, section_id, card_id, status_override, edited_fields_json,
        base_card_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, hub, section_id, card_id) DO UPDATE SET
        status_override = excluded.status_override,
        edited_fields_json = excluded.edited_fields_json,
        base_card_json = excluded.base_card_json,
        updated_at = excluded.updated_at`
    )
    .run(
      args.userId,
      args.hub,
      args.sectionId,
      args.cardId,
      nextStatus,
      hasEditedFields ? JSON.stringify(nextFields) : null,
      JSON.stringify(args.baseCard),
      existing?.created_at || now,
      now
    );
}
