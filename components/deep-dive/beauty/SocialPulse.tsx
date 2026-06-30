import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import EditButton from "@/components/deep-dive/shared/EditButton";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type {
  SocialInstagramGrid,
  SocialTikTok,
  RedditThread,
} from "@/types/deep-dive-beauty";
import type { CitationPreviewPayload } from "@/types/citation-preview";

interface SocialPulseProps {
  title: string;
  subtitle: string;
  instagram: SocialInstagramGrid;
  tiktok: SocialTikTok;
  reddit: { threads: RedditThread[] };
  timestamp: string;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function SocialPulse({
  title,
  subtitle,
  instagram,
  tiktok,
  reddit,
  timestamp,
  onOpenCitations,
}: SocialPulseProps) {
  return (
    <section className="module-container p-12 bg-[#F9F9F9]">
      <EditButton label="Edit Pulse" />
      <div className="text-center space-y-2 mb-16">
        <h3 className="font-display text-5xl italic">{title}</h3>
        <p className="text-xs uppercase tracking-[0.4em] font-bold opacity-40">
          {subtitle}
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
        {/* Instagram */}
        <div className="space-y-6">
          <div className="flex items-center justify-between border-b pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-600 flex items-center justify-center text-white">
                <MaterialIcon name="photo_camera" className="text-xl" />
              </div>
              <div>
                <h4 className="text-sm font-black uppercase tracking-widest">
                  Instagram
                </h4>
                <p className="text-[10px] opacity-60">
                  Visual Trend Alignment
                </p>
              </div>
            </div>
            <button className="text-[10px] font-bold uppercase bg-white px-3 py-1 border border-gray-200">
              Edit
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {instagram.images.map((img, i) => (
              <div key={img.url} className="relative aspect-square">
                <button
                  type="button"
                  className="absolute inset-0 z-[1]"
                  aria-label={`Open citations for Instagram item ${i + 1}`}
                  onClick={() =>
                    onOpenCitations?.({
                      title: "Instagram Trend Signal",
                      subtitle: subtitle,
                      sources: toCitationSources(img.citationUrls || [img.url], {
                        fallbackTitle: "Instagram source",
                        thumbnailUrl: img.url,
                      }),
                    })
                  }
                >
                  <SafeImage
                    alt={img.alt}
                    className="aspect-square object-cover"
                    src={img.url}
                    fill
                    sizes="(max-width: 1024px) 50vw, 16vw"
                  />
                </button>
              </div>
            ))}
            <div className="bg-white flex items-center justify-center border border-dashed border-gray-300">
              <span className="text-[10px] font-bold opacity-40">
                {instagram.hashtagPlaceholder}
              </span>
            </div>
          </div>
          <p className="text-xs italic text-gray-500">{instagram.caption}</p>
        </div>

        {/* TikTok */}
        <div className="space-y-6">
          <div className="flex items-center justify-between border-b pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-black flex items-center justify-center text-white">
                <MaterialIcon name="play_circle" className="text-xl" />
              </div>
              <div>
                <h4 className="text-sm font-black uppercase tracking-widest">
                  TikTok
                </h4>
                <p className="text-[10px] opacity-60">
                  Viral Tutorial Impact
                </p>
              </div>
            </div>
            <button className="text-[10px] font-bold uppercase bg-white px-3 py-1 border border-gray-200">
              Edit
            </button>
          </div>
          <div className="relative group">
            <div className="relative w-full aspect-[4/5]">
              <button
                type="button"
                className="absolute inset-0 z-[1]"
                aria-label="Open citations for TikTok"
                onClick={() =>
                  onOpenCitations?.({
                    title: "TikTok Trend Signal",
                    subtitle: tiktok.username,
                    sources: toCitationSources(
                      tiktok.citationUrls || [tiktok.imageUrl],
                      {
                        fallbackTitle: "TikTok source",
                        thumbnailUrl: tiktok.imageUrl,
                      }
                    ),
                  })
                }
              >
                <SafeImage
                  alt={tiktok.imageAlt}
                  className="w-full object-cover"
                  src={tiktok.imageUrl}
                  fill
                  sizes="(max-width: 1024px) 100vw, 33vw"
                />
              </button>
            </div>
            <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors flex items-center justify-center">
              <MaterialIcon
                name="play_arrow"
                className="text-white text-6xl opacity-80"
              />
            </div>
            <div className="absolute bottom-4 left-4 text-white">
              <p className="font-bold text-sm">{tiktok.username}</p>
              <p className="text-xs opacity-80">{tiktok.stats}</p>
            </div>
          </div>
        </div>

        {/* Reddit */}
        <div className="space-y-6">
          <div className="flex items-center justify-between border-b pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#FF4500] flex items-center justify-center text-white">
                <MaterialIcon name="forum" className="text-xl" />
              </div>
              <div>
                <h4 className="text-sm font-black uppercase tracking-widest">
                  Reddit
                </h4>
                <p className="text-[10px] opacity-60">
                  Deep-Dive Community Reviews
                </p>
              </div>
            </div>
            <button className="text-[10px] font-bold uppercase bg-white px-3 py-1 border border-gray-200">
              Edit
            </button>
          </div>
          <div className="space-y-4">
            {reddit.threads.map((thread, i) => (
              <button
                key={thread.title}
                type="button"
                className="w-full text-left bg-white p-5 border border-gray-100 shadow-sm"
                aria-label={`Open citations for Reddit thread ${i + 1}`}
                onClick={() =>
                  onOpenCitations?.({
                    title: thread.title,
                    subtitle: thread.subreddit,
                    sources: toCitationSources(
                      thread.threadUrl ? [thread.threadUrl] : [],
                      {
                        fallbackTitle: "Reddit thread",
                      }
                    ),
                  })
                }
              >
                <p className="text-[10px] font-bold text-primary mb-2">
                  {thread.subreddit} &bull; {thread.timeAgo}
                </p>
                <p className="text-sm font-bold mb-2">{thread.title}</p>
                <div className="flex gap-4 text-[10px] font-bold opacity-40">
                  <span>{thread.upvotes}</span>
                  <span>{thread.comments}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
