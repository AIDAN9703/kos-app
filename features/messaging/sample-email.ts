import { MAIL_FROM } from "@/shared/lib/services/email-transport";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { renderEmail, type RenderedEmail, type TemplateData, type TemplateName } from "./templates";
import { SAMPLES } from "./templates/samples";

/** Where the samples' links point (samples.ts). */
const SAMPLE_SITE = "https://kos.test";

/** An automated email as it goes out, with sample details in place of a guest's. */
export function renderSampleEmail<T extends TemplateName>(
  template: T
): RenderedEmail & { from: string } {
  const here = JSON.stringify(SAMPLES[template]).replaceAll(SAMPLE_SITE, getBaseUrl());
  return { ...renderEmail(template, JSON.parse(here) as TemplateData[T]), from: MAIL_FROM };
}
