"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger
} from "../ui/sheet";
// Landing's booking gate (email modal) isn't on the blog; these are its event
// names, kept so this file stays a straight copy. Nothing on the blog fires them.
const OPEN_BOOKING_GATE_EVENT = "keploy:open-booking-gate";
const BOOKING_GATE_OPENED_EVENT = "keploy:booking-gate-opened";
import { Menu } from "lucide-react";
import { Button } from "./button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../ui/accordion";
import Link from "next/link";
import { cn } from "../../lib/utils/utils";
import BookACallButton from "./BookACallButton";
import {
  productsNav,
  solutionsNav,
  developersNav,
  resourcesNav,
} from "../../config/nav";

const MobileNavSection = ({
  title,
  items,
  featuredContent,
  footerLinks,
  className,
}: {
  title: string;
  items: any[];
  featuredContent?: any;
  footerLinks?: any[];
  className?: string;
}) => {
  return (
    <AccordionItem value={title} className={className}>
      <AccordionTrigger className="text-[1rem] leading-[1.5715] text-black/90">
        {title}
      </AccordionTrigger>
      <AccordionContent>
        <div className="space-y-4 px-1">
          {items.map((column, idx) => (
            <div key={idx}>
              <div className="mb-2">
                {column.isClickable ? (
                  <Link
                    href={column.href}
                    className="text-[1rem] leading-[1.5715] font-medium text-muted-foreground hover:text-primary"
                  >
                    {column.title}
                  </Link>
                ) : (
                  <p className="text-[1rem] leading-[1.5715] font-medium text-muted-foreground">
                    {" "}
                    {column.title}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                {column.items.map((item: any, itemIdx: number) => (
                  <Link
                    key={itemIdx}
                    href={item.href}
                    className="group flex items-center gap-2 rounded-lg p-2 text-[1rem] leading-[1.5715] hover:bg-accent"
                  >
                    <span
                      className={cn(
                        "p-1 rounded-md border border-muted-foreground/20",
                        "group-hover:bg-orange-500/10",
                      )}
                    >
                      <item.icon className={cn("h-4 w-4", item.iconColor)} />
                    </span>
                    <span className="font-medium text-black/90">
                      {item.title}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
          {featuredContent && (
            <div className="mt-4 space-y-2">
              <p className="text-[1rem] leading-[1.5715] font-medium text-black/90 ">
                {featuredContent.title}
              </p>
              <Link
                href={featuredContent.featuredCard.href}
                className="block rounded-lg border p-3 hover:bg-accent"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "w-12 h-12 rounded-lg flex items-center justify-center",
                      featuredContent.featuredCard.logoBg,
                    )}
                  >
                    <featuredContent.featuredCard.logo />
                  </div>
                  <p className="text-[1rem] leading-[1.5715]">
                    {featuredContent.featuredCard.title}
                  </p>
                </div>
              </Link>
            </div>
          )}
          {footerLinks && (
            <div className="mt-4 space-y-2 border-t pt-4">
              {footerLinks.map((link, idx) => (
                <Link
                  key={idx}
                  href={link.href}
                  className="block rounded-lg border border-orange-400 p-3 hover:bg-accent"
                >
                  <p className="text-[1rem] leading-[1.5715] font-semibold text-black/90">
                    {link.title}
                  </p>
                  {link.description && (
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {link.description}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
};

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const closingForBookingRef = useRef(false);
  openRef.current = open;

  useEffect(() => {
    const closeMenu = () => {
      if (!openRef.current) return;
      closingForBookingRef.current = true;
      setOpen(false);
    };
    window.addEventListener(OPEN_BOOKING_GATE_EVENT, closeMenu);
    window.addEventListener(BOOKING_GATE_OPENED_EVENT, closeMenu);
    return () => {
      window.removeEventListener(OPEN_BOOKING_GATE_EVENT, closeMenu);
      window.removeEventListener(BOOKING_GATE_OPENED_EVENT, closeMenu);
    };
  }, []);

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          closingForBookingRef.current = false;
        }
        setOpen(nextOpen);
      }}
    >
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Open navigation menu"
          data-mobile-nav-trigger="true"
        >
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        data-mobile-nav-sheet="true"
        className="flex w-full max-w-[300px] flex-col gap-0 p-0 pt-2 bg-[hsl(0_0%_97%)] tracking-[-0.01em] antialiased [&_button]:[letter-spacing:inherit]"
        // The sheet renders outside the header, so it takes landing's font here.
        style={{ fontFamily: "var(--font-dm-sans), sans-serif" }}
        onCloseAutoFocus={(e) => {
          if (closingForBookingRef.current) {
            closingForBookingRef.current = false;
            e.preventDefault();
          }
        }}
      >
      <SheetTitle className="px-6 pt-4 text-black/85 font-semi">Menu</SheetTitle>
        <div data-testid="mobile-nav-scroll" className="min-h-0 flex-1 overflow-y-auto px-6">
          <Accordion type="single" collapsible className="w-full">
            {/* Products/Developers are hidden here from md (768px) up — TabletNav already
                covers them there as the scaled mega panel, and rendering both would show
                the same section twice with different markup (cards vs. this accordion
                list). Solutions/Resources stay in this sheet at every width since
                TabletNav intentionally leaves them out for space. */}
            <MobileNavSection
              title="Products"
              items={productsNav.mainColumns}
              featuredContent={productsNav.featuredContent}
              className="md:hidden"
            />
            <MobileNavSection
              title="Solutions"
              items={solutionsNav.mainColumns}
              featuredContent={solutionsNav.featuredContent}
            />
            <MobileNavSection
              title="Developers"
              items={developersNav.mainColumns}
              featuredContent={developersNav.featuredContent}
              className="md:hidden"
            />
            <MobileNavSection
              title="Resources"
              items={resourcesNav.mainColumns}
              featuredContent={resourcesNav.featuredContent}
              footerLinks={resourcesNav.footerLinks}
            />

            <div className="py-4 border-t">
             <Link
               href="https://keploy.io/pricing"
               className="flex w-full items-center justify-between py-2 font-medium hover:underline"
             >
               Pricing
             </Link>
            </div>
          </Accordion>
        </div>
        <div className="flex shrink-0 flex-col gap-2 p-6 border-t bg-white">
          <SheetClose asChild>
            <Button
              variant="default"
              asChild
              className="w-full text-white px-6 py-2 bg-gradient-to-r from-orange-500 to-red-500 hover:from-red-500 hover:to-orange-500 rounded-full shadow-lg hover:shadow-xl transition-all duration-300 ease-in-out items-center justify-center"
            >
              <Link href="https://app.keploy.io/" target="_blank" rel="noopener noreferrer">
                Try for Free
              </Link>
            </Button>
          </SheetClose>
          {/* Close the nav sheet explicitly when the booking CTA opens the email gate. */}
          <SheetClose asChild>
            <BookACallButton
              placement="mobile_nav"
              onClick={() => {
                closingForBookingRef.current = true;
                setOpen(false);
              }}
              className="inline-flex w-full items-center justify-center rounded-full border border-indigo-200 px-6 py-2 text-[1rem] leading-[1.5715] font-medium text-indigo-900 transition-colors hover:bg-indigo-50"
            >
              Book a call
            </BookACallButton>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}
