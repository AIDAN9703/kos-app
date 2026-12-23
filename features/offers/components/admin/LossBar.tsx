import { FORM_BAR } from "@/shared/admin/components/FormBar";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";
import type { OfferExample } from "../../domain/offer-rules";

/**
 * The form's bar once its button was pressed on a discount that loses money: how much, and the
 * second press. The bar with the pressed button is gone, so the focus comes here, to the way back:
 * a second Enter never accepts the loss.
 */
export function LossBar({
  example,
  saving,
  action,
  onAccept,
  onEdit,
}: {
  example: OfferExample;
  saving: boolean;
  action: string;
  onAccept: () => void;
  onEdit: () => void;
}) {
  const dollars = (cents: number) => formatCents(cents, { showZeroCents: false });
  return (
    <div className={FORM_BAR}>
      <Notice
        tone="warning"
        role="alert"
        title="KOS loses money at this discount"
        className="relative"
      >
        <div className="mt-1 flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0">
            About {dollars(-example.aboutCents)} on a {dollars(example.charterCents)} charter, after
            card fees.
          </p>
          <div className="flex shrink-0 gap-2 max-sm:*:flex-1">
            <Button
              type="button"
              variant="glass"
              size="pill"
              autoFocus
              disabled={saving}
              onClick={onEdit}
            >
              Edit discount
            </Button>
            <Button
              type="button"
              variant="warning"
              size="pill"
              disabled={saving}
              // The second click of a double click isn't a second thought.
              onClick={(e) => (e.detail > 1 ? undefined : onAccept())}
            >
              {saving ? "Saving…" : action}
            </Button>
          </div>
        </div>
      </Notice>
    </div>
  );
}
