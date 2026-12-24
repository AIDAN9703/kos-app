import type { ComponentType } from "react";
import { Facebook, Instagram } from "lucide-react";
import { FaTiktok, FaYoutube } from "react-icons/fa";
import { CHANNEL_LABEL, channelWords } from "@/features/marketing/domain/social-posts";
import { SOCIAL_CHANNELS, type SocialChannel } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";

const ICON: Record<SocialChannel, ComponentType<{ className?: string }>> = {
  INSTAGRAM: Instagram,
  FACEBOOK: Facebook,
  TIKTOK: FaTiktok,
  YOUTUBE: FaYoutube,
};

/** The channels a post is for, as small glyphs in the color of the text, with their names read out. */
export function ChannelIcons({
  channels,
  className,
}: {
  channels: readonly SocialChannel[];
  className?: string;
}) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      <span className="sr-only">{channelWords(channels)}</span>
      {SOCIAL_CHANNELS.filter((c) => channels.includes(c)).map((c) => (
        <ChannelIcon key={c} channel={c} className="size-3" />
      ))}
    </span>
  );
}

function ChannelIcon({ channel, className }: { channel: SocialChannel; className: string }) {
  const Icon = ICON[channel];
  return <Icon aria-hidden className={className} />;
}

/** The channels a post goes to: a checkbox each, drawn as its name and glyph on a chip. */
export function ChannelPicker({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: readonly SocialChannel[];
  onChange: (channels: SocialChannel[]) => void;
  invalid: boolean;
}) {
  return (
    <div
      role="group"
      id={id}
      // The cursor goes to the group when none is selected (focusField).
      tabIndex={-1}
      aria-label="Channels"
      aria-describedby={`${id}-message`}
      className="grid grid-cols-2 gap-x-4 gap-y-2 outline-none"
    >
      {SOCIAL_CHANNELS.map((channel) => (
        <label
          key={channel}
          className={cn(
            "relative flex h-11 cursor-pointer items-center gap-2.5 rounded-control border px-3.5 text-sm font-medium text-muted-foreground transition-colors select-none hover:text-foreground",
            "has-focus-visible:border-ring has-focus-visible:ring-1 has-focus-visible:ring-ring",
            "has-checked:border-foreground/50 has-checked:bg-foreground/10 has-checked:text-foreground",
            invalid ? "border-destructive" : "border-input"
          )}
        >
          <input
            type="checkbox"
            className="sr-only"
            checked={value.includes(channel)}
            aria-invalid={invalid || undefined}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, channel] : value.filter((c) => c !== channel))
            }
          />
          <ChannelIcon channel={channel} className="size-4 shrink-0" />
          {CHANNEL_LABEL[channel]}
        </label>
      ))}
    </div>
  );
}
