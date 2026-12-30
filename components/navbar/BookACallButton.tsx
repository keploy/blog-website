"use client";

import React from "react";
import { BOOKING_URL as BOOKING_LINK } from "../../lib/constants";

type Props = {
  placement: string;
  ariaLabel?: string;
} & React.AnchorHTMLAttributes<HTMLAnchorElement>;

/**
 * "Book a call" CTA. Renders a direct link to the Google booking page (opens in a new
 * tab) — no in-site dialog. CtaClickTracker matches this href and fires
 * `book_call_click` with `cta_placement` from `data-cta-placement`; BookAppointmentTracker
 * separately fires the gated Google Ads booking conversion.
 *
 * Usable from server components, and composes with Radix `asChild` (e.g.
 * <SheetClose asChild>) — it forwards its ref and passes any injected onClick through.
 */
const BookACallButton = React.forwardRef<HTMLAnchorElement, Props>(function BookACallButton(
  { placement, ariaLabel, className, children, ...rest },
  ref,
) {
  return (
    <a
      ref={ref}
      href={BOOKING_LINK}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ariaLabel}
      className={className}
      data-cta-placement={placement}
      {...rest}
    >
      {children}
    </a>
  );
});

export default BookACallButton;
