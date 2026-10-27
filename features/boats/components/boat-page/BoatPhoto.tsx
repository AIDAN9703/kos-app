import { Image as IKImage } from "@imagekit/next";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { cn } from "@/shared/lib/utils/general-utils";

/** One of the boat's photos, sized for where it shows: the header ("hero") or a strip ("thumb"). */
export function BoatPhoto({
  url,
  context,
  sizes,
  className,
  alt = "",
}: {
  url: string;
  context: "hero" | "thumb";
  sizes: string;
  className?: string;
  alt?: string;
}) {
  const props = getImageKitProps(url, context);
  return (
    <IKImage
      src={props.src}
      alt={alt}
      width={props.width}
      height={props.height}
      sizes={sizes}
      transformation={props.transformation}
      className={cn("object-cover", className)}
    />
  );
}
