"use client";

import { useRef, useState, useTransition } from "react";
import Image from "next/image";
import { ImagePlus, LoaderCircle, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/action-button";
import { ProductImage } from "@/components/product-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fileUrl } from "@/lib/files-url";
import { cn } from "@/lib/utils";
import { deleteProductImage, setCoverImage, uploadProductImage } from "../actions";

const MAX_SIDE = 1600;
const MAX_IMAGES = 8;

/** Shrinks a camera photo to ≤1600px and re-encodes it (WebP, or JPEG where WebP encoding is missing). */
async function resizeImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await encode("image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("Could not process this photo");
  return jpeg;
}

export function ProductGallery({
  productId,
  productName,
  images,
  canManage,
}: {
  productId: string;
  productName: string;
  images: { id: string; fileId: string }[];
  canManage: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = images.find((i) => i.id === selectedId) ?? images[0] ?? null;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, startUpload] = useTransition();
  const [progress, setProgress] = useState("");

  function onFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = Array.from(list).slice(0, Math.max(0, MAX_IMAGES - images.length));
    if (files.length < list.length) toast.warning(`Only ${MAX_IMAGES} photos per product — extra files were skipped.`);
    startUpload(async () => {
      let added = 0;
      for (const [index, file] of files.entries()) {
        setProgress(files.length > 1 ? `Uploading ${index + 1} of ${files.length}…` : "Uploading…");
        try {
          const blob = await resizeImage(file);
          const formData = new FormData();
          formData.append("image", blob, file.name.replace(/\.[^.]+$/, "") + (blob.type === "image/webp" ? ".webp" : ".jpg"));
          const result = await uploadProductImage(productId, formData);
          if (result.status === "error") toast.error(`${file.name}: ${result.message}`);
          else added++;
        } catch {
          toast.error(`${file.name}: this file isn't a photo we can read.`);
        }
      }
      setProgress("");
      if (added > 0) toast.success(added === 1 ? "Photo added." : `${added} photos added.`);
      if (inputRef.current) inputRef.current.value = "";
    });
  }

  return (
    <div className="grid gap-3">
      <div className="glass-subtle relative aspect-square overflow-hidden rounded-2xl">
        {selected ? (
          <Image
            src={fileUrl(selected.fileId)}
            alt={productName}
            fill
            unoptimized
            priority
            sizes="(min-width:1024px) 40vw, 100vw"
            className="object-contain"
          />
        ) : (
          <ProductImage fileId={null} alt="" className="size-full" />
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-background/60 text-sm font-semibold backdrop-blur-sm">
            <LoaderCircle className="size-5 animate-spin" /> {progress}
          </div>
        )}
      </div>

      {(images.length > 1 || canManage) && (
        <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5">
          {images.map((image, index) => (
            <li key={image.id}>
              <button
                type="button"
                onClick={() => setSelectedId(image.id)}
                aria-label={`Show photo ${index + 1}`}
                aria-pressed={selected?.id === image.id}
                className={cn(
                  "relative block aspect-square w-full overflow-hidden rounded-xl ring-2 ring-transparent transition focus-visible:outline-none focus-visible:ring-ring",
                  selected?.id === image.id && "ring-primary",
                )}
              >
                <ProductImage fileId={image.fileId} alt="" className="size-full" sizes="80px" />
                {index === 0 && (
                  <span className="absolute top-1 left-1 rounded-full bg-primary p-0.5 text-primary-foreground" title="Cover photo">
                    <Star className="size-3" aria-label="Cover photo" />
                  </span>
                )}
              </button>
            </li>
          ))}
          {canManage && images.length < MAX_IMAGES && (
            <li>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="glass-subtle flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-dashed text-xs font-semibold text-primary hover:bg-accent disabled:opacity-50"
              >
                <ImagePlus className="size-5" aria-hidden /> Add
              </button>
            </li>
          )}
        </ul>
      )}

      {canManage && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => onFiles(e.target.files)}
          />
          {selected && (
            <div className="flex flex-wrap items-center gap-2">
              {images[0]?.id === selected.id ? (
                <Badge>
                  <Star /> Cover photo
                </Badge>
              ) : (
                <ActionButton action={setCoverImage.bind(null, selected.id)}>
                  <Star /> Make cover
                </ActionButton>
              )}
              <ActionButton
                variant="destructive-outline"
                action={async () => {
                  const result = await deleteProductImage(selected.id);
                  if (result.status === "success") setSelectedId(null);
                  return result;
                }}
                confirm={{
                  title: "Remove this photo?",
                  description: "The photo will be deleted. This can't be undone.",
                  confirmLabel: "Remove photo",
                  destructive: true,
                }}
              >
                <Trash2 /> Remove
              </ActionButton>
            </div>
          )}
          {images.length === 0 && (
            <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={uploading}>
              <ImagePlus /> Add photos (camera or gallery)
            </Button>
          )}
        </>
      )}
    </div>
  );
}
