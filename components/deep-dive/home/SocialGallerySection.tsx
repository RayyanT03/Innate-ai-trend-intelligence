import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type { GalleryImage } from "@/types/deep-dive-home";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface SocialGallerySectionProps {
  timestamp: string;
  images: GalleryImage[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function SocialGallerySection({
  timestamp,
  images,
  citationCatalog,
  onOpenCitations,
}: SocialGallerySectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Social Proof Gallery</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="columns-2 md:columns-4 gap-4 space-y-4">
        {images.map((img, i) => (
          <div
            key={`${img.imageUrl}-${i}`}
            className="relative group/card overflow-hidden bg-gray-200"
          >
            <div className="platform-tag">
              <MaterialIcon
                name={img.platformIcon}
                className={`platform-icon ${img.platformIconColor}`}
              />
              <span className="text-[9px] font-bold tracking-tighter">
                {img.platform}
              </span>
            </div>
            <SafeImage
              className="w-full"
              src={img.imageUrl}
              alt={`${img.platform} post`}
              width={400}
              height={500}
            />
            <button
              type="button"
              className="absolute inset-0"
              aria-label={`Open citations for ${img.platform}`}
              onClick={() =>
                onOpenCitations?.({
                  title: `${img.platform} social proof`,
                  subtitle: img.platform,
                  sources: toCitationSources(img.citationUrls || [], {
                    fallbackTitle: img.platform,
                    thumbnailUrl: img.imageUrl,
                    metadataByUrl: citationCatalog,
                  }),
                })
              }
            />
          </div>
        ))}
      </div>
    </section>
  );
}
