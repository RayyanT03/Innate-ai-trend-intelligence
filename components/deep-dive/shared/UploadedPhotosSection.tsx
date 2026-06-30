"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type {
  UploadedPhoto,
  UploadedPhotosSection as UploadedPhotosSectionData,
} from "@/types/deep-dive-home";

interface UploadedPhotosSectionProps {
  category: "home" | "beauty";
  slug: string;
  section?: UploadedPhotosSectionData;
  isManager: boolean;
  activeVersion?: string;
}

type GalleryPhoto = UploadedPhoto & { uploading?: boolean };

const PHOTO_ENDPOINT = "/api/deep-dive/uploaded-photos";
const UPLOAD_ENDPOINT = "/api/uploads/deep-dive-photo";

export default function UploadedPhotosSection({
  category,
  slug,
  section,
  isManager,
  activeVersion,
}: UploadedPhotosSectionProps) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>(section?.photos ?? []);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const versionRef = useRef<string | undefined>(activeVersion);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Re-initialise from server data only when the deep dive itself changes
  // (navigation between trends, or a full page reload). After mount the
  // authoritative response from persist() is the source of truth — re-syncing
  // on every `section` prop change would let a stale server refetch clobber a
  // photo the user just uploaded or removed, which is why the gallery used to
  // only reflect changes after a manual refresh.
  useEffect(() => {
    setPhotos(section?.photos ?? []);
    versionRef.current = activeVersion;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, slug]);

  const persist = useCallback(
    async (payload: Record<string, unknown>) => {
      const send = (expectedVersion: string | undefined) =>
        fetch(PHOTO_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category,
            slug,
            expectedVersion,
            ...payload,
          }),
        });
      let res = await send(versionRef.current);
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        // Another manager edited concurrently — reconcile to server truth.
        versionRef.current = data.version;
        setPhotos((data.uploadedPhotos?.photos ?? []) as GalleryPhoto[]);
        if (typeof data.version === "string") {
          res = await send(data.version);
          const retryData = await res.json().catch(() => ({}));
          if (res.ok && retryData.success) {
            versionRef.current = retryData.version;
            return retryData.uploadedPhotos?.photos as UploadedPhoto[] | undefined;
          }
          throw new Error(retryData.error || "Request failed");
        }
        throw new Error("Photos changed elsewhere — reloaded the latest set.");
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Request failed");
      }
      versionRef.current = data.version;
      return data.uploadedPhotos?.photos as UploadedPhoto[] | undefined;
    },
    [category, slug]
  );

  const handleFiles = useCallback(
    async (files: FileList) => {
      setError(null);
      const list = Array.from(files);
      for (const file of list) {
        const tempId = `temp-${crypto.randomUUID()}`;
        const objectUrl = URL.createObjectURL(file);
        setPhotos((prev) => [
          ...prev,
          {
            id: tempId,
            imageUrl: objectUrl,
            uploadedAt: new Date().toISOString(),
            uploading: true,
          },
        ]);
        setBusy(true);
        try {
          const form = new FormData();
          form.set("category", category);
          form.set("slug", slug);
          form.set("file", file);
          const uploadRes = await fetch(UPLOAD_ENDPOINT, {
            method: "POST",
            body: form,
          });
          const uploadData = await uploadRes.json().catch(() => ({}));
          if (!uploadRes.ok || !uploadData.success) {
            throw new Error(uploadData.error || "Upload failed");
          }
          const photo: UploadedPhoto = uploadData.photo;
          const serverPhotos = await persist({ action: "add", photo });
          if (serverPhotos) {
            setPhotos(serverPhotos as GalleryPhoto[]);
          } else {
            setPhotos((prev) => prev.map((p) => (p.id === tempId ? photo : p)));
          }
          URL.revokeObjectURL(objectUrl);
        } catch (e) {
          URL.revokeObjectURL(objectUrl);
          setPhotos((prev) => prev.filter((p) => p.id !== tempId));
          setError(e instanceof Error ? e.message : "Upload failed");
        } finally {
          setBusy(false);
        }
      }
    },
    [category, slug, persist]
  );

  const onInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        void handleFiles(e.target.files);
      }
      e.target.value = "";
    },
    [handleFiles]
  );

  const handleRemove = useCallback(
    async (photoId: string) => {
      setError(null);
      const snapshot = photos;
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
      try {
        await persist({ action: "remove", photoId });
      } catch (e) {
        setPhotos(snapshot);
        setError(e instanceof Error ? e.message : "Could not remove photo");
      }
    },
    [photos, persist]
  );

  const handleCaption = useCallback(
    async (photoId: string, caption: string) => {
      const original = photos.find((p) => p.id === photoId)?.caption ?? "";
      if (caption === original) return;
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, caption } : p))
      );
      try {
        await persist({ action: "update-caption", photoId, caption });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save caption");
      }
    },
    [photos, persist]
  );

  // Hide entirely from visitors when there is nothing to show.
  if (photos.length === 0 && !isManager) return null;

  return (
    <section data-testid="uploaded-photos-section">
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Uploaded Photos</h2>
        <div className="flex items-center gap-4">
          {section?.timestamp ? <TimestampBadge text={section.timestamp} /> : null}
          {isManager && (
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 border border-primary/15 bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-primary/70 transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
            >
              <MaterialIcon name="add_photo_alternate" className="text-sm" />
              {busy ? "Uploading…" : "Upload Photos"}
            </button>
          )}
        </div>
      </div>

      {isManager && (
        <p className="mb-4 text-[11px] font-medium text-primary/45">
          Photos attached here are shared on this deep dive for other users and
          viewers.
        </p>
      )}

      {isManager && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={onInputChange}
        />
      )}

      {error && (
        <p className="mb-4 text-[11px] font-medium text-red-600">{error}</p>
      )}

      {photos.length === 0 && isManager ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/20 bg-primary/[0.02] py-16 text-primary/50 transition-colors hover:border-primary/40 hover:text-primary/70 disabled:opacity-50"
        >
          <MaterialIcon name="add_photo_alternate" className="text-4xl" />
          <span className="text-[11px] font-bold uppercase tracking-[0.2em]">
            Add your first photo
          </span>
          <span className="text-xs">JPEG, PNG, or WebP · up to 8 MB</span>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo, index) => (
            <figure
              key={photo.id}
              className="group/photo relative flex flex-col"
            >
              <div className="relative aspect-[4/5] w-full overflow-hidden rounded-lg bg-stone-100">
                <SafeImage
                  src={photo.imageUrl}
                  alt={photo.caption || "Uploaded photo"}
                  fill
                  sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  className="object-cover transition-transform duration-700 group-hover/photo:scale-[1.03]"
                  fallbackText="Photo"
                  unoptimized
                />

                {photo.uploading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px]">
                    <div className="h-2 w-2 animate-pulse rounded-full bg-white" />
                  </div>
                )}

                {!photo.uploading && (
                  <button
                    type="button"
                    aria-label="View photo"
                    onClick={() => setLightboxIndex(index)}
                    className="absolute inset-0"
                  />
                )}

                {photo.caption ? (
                  <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-3 pt-10 text-[11px] font-medium leading-snug text-white opacity-0 transition-opacity duration-300 group-hover/photo:opacity-100">
                    {photo.caption}
                  </figcaption>
                ) : null}

                {isManager && !photo.uploading && (
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={() => handleRemove(photo.id)}
                    className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition-opacity hover:bg-red-500 group-hover/photo:opacity-100"
                  >
                    <MaterialIcon name="close" className="text-sm" />
                  </button>
                )}
              </div>

              {isManager && !photo.uploading && (
                <input
                  type="text"
                  defaultValue={photo.caption ?? ""}
                  placeholder="Add a caption…"
                  maxLength={280}
                  onBlur={(e) => handleCaption(photo.id, e.target.value.trim())}
                  className="mt-2 w-full border-b border-transparent bg-transparent px-0.5 py-1 text-xs text-gray-600 transition-colors placeholder:text-gray-300 hover:border-gray-200 focus:border-primary/40 focus:outline-none"
                />
              )}
            </figure>
          ))}
        </div>
      )}

      {lightboxIndex !== null && photos[lightboxIndex] && (
        <Lightbox
          photos={photos}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      )}
    </section>
  );
}

interface LightboxProps {
  photos: GalleryPhoto[];
  index: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
}

function Lightbox({ photos, index, onClose, onNavigate }: LightboxProps) {
  const photo = photos[index];
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) onNavigate(index - 1);
      else if (e.key === "ArrowRight" && index < photos.length - 1)
        onNavigate(index + 1);
    }
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [index, photos.length, onClose, onNavigate]);

  if (!photo) return null;

  return (
    <div
      data-testid="uploaded-photo-lightbox"
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/90"
      onClick={onClose}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
      >
        <MaterialIcon name="close" className="text-xl" />
      </button>

      {hasPrev && (
        <button
          type="button"
          aria-label="Previous photo"
          onClick={(e) => {
            e.stopPropagation();
            onNavigate(index - 1);
          }}
          className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:left-6"
        >
          <MaterialIcon name="chevron_left" className="text-2xl" />
        </button>
      )}
      {hasNext && (
        <button
          type="button"
          aria-label="Next photo"
          onClick={(e) => {
            e.stopPropagation();
            onNavigate(index + 1);
          }}
          className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:right-6"
        >
          <MaterialIcon name="chevron_right" className="text-2xl" />
        </button>
      )}

      <div
        className="relative flex max-h-[88vh] w-full max-w-5xl flex-col items-center px-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-[78vh] w-full">
          <SafeImage
            src={photo.imageUrl}
            alt={photo.caption || "Uploaded photo"}
            fill
            sizes="100vw"
            className="object-contain"
            fallbackText="Photo"
            unoptimized
          />
        </div>
        {photo.caption ? (
          <p className="mt-4 max-w-2xl text-center text-sm text-white/80">
            {photo.caption}
          </p>
        ) : null}
        <p className="mt-2 text-[11px] uppercase tracking-[0.2em] text-white/40">
          {index + 1} / {photos.length}
        </p>
      </div>
    </div>
  );
}
