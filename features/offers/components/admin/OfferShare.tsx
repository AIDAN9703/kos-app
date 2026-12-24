"use client";

import { Fragment } from "react";
import { ChevronDown } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { CopyOfferLink } from "./CopyOfferLink";
import { drawQr, qrSvg } from "./qr-code";

const PNG_SIZE = 1024;

/** On a phone, a little less padding, so both buttons fit on one line. */
const SNUG = "max-sm:px-4";

/** The same QR code as a picture for screens, drawn by the browser. */
function qrPng(link: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PNG_SIZE;
  drawQr(canvas.getContext("2d")!, link, PNG_SIZE);
  return canvas.toDataURL("image/png");
}

function download(address: string, fileName: string) {
  const link = document.createElement("a");
  link.href = address;
  link.download = fileName;
  link.click();
}

/** The offer's link, and its QR code to post or print. The link is the one its emails carry. */
export function OfferShare({ code, url }: { code: string; url: string }) {
  const svg = qrSvg(url);
  return (
    <GlassPanel title="Share">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn here, there's no file to optimize */}
        <img src={svg} alt={`QR code for ${code}`} className="size-28 shrink-0 rounded-control" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-xs text-muted-foreground">Link</p>
          <p className="mt-1 text-sm font-semibold wrap-anywhere select-all">
            {/* It may wrap at a slash, before it has to anywhere else. */}
            {url
              .replace(/^https?:\/\//, "")
              .split(/(?=\/)/)
              .map((part) => (
                <Fragment key={part}>
                  {part}
                  <wbr />
                </Fragment>
              ))}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyOfferLink code={code} url={url} className={SNUG} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="glass" size="pill" className={SNUG}>
                Download QR code
                <ChevronDown aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => download(qrPng(url), `${code}-qr-code.png`)}>
                PNG
                <span className="ml-auto text-xs text-muted-foreground">
                  {PNG_SIZE} x {PNG_SIZE}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => download(svg, `${code}-qr-code.svg`)}>
                SVG
                <span className="ml-auto text-xs text-muted-foreground">Print</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </GlassPanel>
  );
}
