import Image from "next/image";
import { Package } from "lucide-react";
import { fileUrl } from "@/lib/files-url";
import { cn } from "@/lib/utils";

/**
 * Product photo, or a placeholder when there is none. Photos are served by /api/files (behind
 * sign-in), so Next's image optimizer — which fetches without the user's cookie — is bypassed.
 */
export function ProductImage({
  fileId,
  alt,
  className,
  sizes = "120px",
  priority,
}: {
  fileId: string | null | undefined;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-foreground/[0.04]", className)}>
      {fileId ? (
        <Image src={fileUrl(fileId)} alt={alt} fill sizes={sizes} unoptimized priority={priority} className="object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-subtle/50">
          <Package className="size-1/3 max-h-10 max-w-10" aria-hidden />
        </div>
      )}
    </div>
  );
}
