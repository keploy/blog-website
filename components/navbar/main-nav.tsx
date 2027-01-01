// Copied from the landing repo (components/layout/main-nav.tsx). Landing's Tailwind
// type scale is larger than the blog's (its text-sm is 16px), so size classes in the
// copied navbar files are written as landing's exact values, e.g. text-[1rem].
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils/utils";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "../ui/navigation-menu";
import {
  resourcesNav,
  solutionsNav,
  productsNav,
  developersNav,
} from "../../config/nav";
import { Card, CardContent } from "../ui/card";
import Image from "next/image";
import type { StaticImageData } from "next/image";
import { InfoCardBlock } from "./nav-card";

interface FeaturedCardContent {
  href: string;
  logo: React.FC<React.SVGProps<SVGSVGElement>>;
  title: string;
  subtitle?: string;
  logoBg?: string;
}
interface QuickLink {
  title: string;
  href: string;
  icon: any;
  iconColor: string;
  sectionTitle?: string;
}

interface BlockItem {
  title: string;
  href: string;
  description?: string;
  image?: string | StaticImageData;
  target?: string;
  fontColor?: string;
}
type BlockProps = {
  item: BlockItem;
  aspectRatio?: string;
  minHeight?: string;
};

// Shared with TabletNav's CSS-scale wrapper, which needs these as plain JS
// numbers to size its pre-scale box. Tailwind's class scanner only picks up
// literal strings, so these can't be interpolated into the min-w-[850px] /
// h-[350px] classes below — if you resize a panel, update both.
// Width is shared by all four mega-menu panels (Products/Solutions/Developers/
// Resources all use min-w-[850px]). Height is NOT: it only matches the Products
// and Developers panels (both h-[350px]) — the only two TabletNav scales.
// Solutions is h-[250px] and Resources adds a footer row, so don't reuse this
// for either of those.
export const MEGA_MENU_PANEL_WIDTH = 850;
export const PRODUCTS_DEVELOPERS_PANEL_HEIGHT = 350;

// wrapTitle: let the title wrap instead of truncating (the 5-card Solutions row is too narrow for one line).
export const ResponsiveBlock = ({
  item,
  className = "",
  wrapTitle = false,
}: BlockProps & { className?: string; wrapTitle?: boolean }) => (
  <Link
    href={item.href}
    target={item.target || "_self"}
    className={`group block w-full h-full ${className}`}
  >
    <div className="relative h-full w-full rounded-xl p-[1.5px] bg-gradient-to-r from-[#FF7A0C] to-[#FFA74F]/[0.36] transition-all duration-200 group-hover:scale-[1.01]"> {/* Gradient border, scale/transition moved here */}
      <Card className="relative h-full w-full overflow-hidden rounded-[calc(0.75rem-3px)] bg-card"> 
        <CardContent className="relative w-full h-full p-0">
          <div className="absolute inset-x-0 top-0 h-1/3  pointer-events-none z-[1]" />

          {item.image && (
            <Image
              src={item.image}
              alt={item.title}
              fill
              className="object-cover w-full h-full transition-all duration-300 group-hover:blur-[1px]" // Blur effect remains on image
              priority
            />
          )}
          {/* Text content */}
          <div className="absolute z-10 text-left px-3 py-2 backdrop-blur-sm bg-white/10 rounded-lg"> {/* Keep backdrop blur if desired */}
            <h3
              className={cn(
                "text-[1rem] leading-[1.5715] font-medium",
                wrapTitle ? "leading-snug" : "whitespace-nowrap truncate",
                item.fontColor || "text-primary/80" // Use appropriate text color for contrast
              )}
            >
              {item.title}
            </h3>
            {item.description && (
              <p className="text-[.75em] text-muted-foreground">
                {item.description}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  </Link>
);
const FeaturedCard = ({ content }: { content: FeaturedCardContent }) => (
  // Outer div for gradient border
  <div className="rounded-lg p-[1.5px] "> {/* Gradient border */}
    {/* Inner Link/Content Area */}
    <Link
      href={content.href}
      className="group relative block w-full overflow-hidden rounded-[calc(0.5rem-1.5px)] p-2 transition-all duration-200 bg-[#FFFCFA]" // Inner background
      target="_blank" // Assuming it opens in a new tab based on config
    >
      <div className="flex items-center gap-3"> {/* Flex container for logo and text */}
        {/* Logo container */}
        <div
          className={cn(
            "relative w-10 h-10 flex-shrink-0 border border-orange-100 rounded-md flex items-center justify-center", // Adjusted border color
            content.logoBg || "bg-white" // Default white background for logo area
          )}
        >
          <content.logo className="w-6 h-6 text-primary/80" /> {/* Logo */}
        </div>
        {/* Text container */}
        <div className="flex flex-col">
          <p className="text-[12px] font-medium leading-snug text-primary/90 group-hover:text-primary transition-colors"> {/* Title */}
            {content.title}
          </p>
          {/* Subtitle (conditionally rendered) */}
          {content.subtitle && (
            <p className="text-[10px] text-muted-foreground leading-snug mt-0.5"> {/* Subtitle styling */}
              {content.subtitle}
            </p>
          )}
        </div>
      </div>
    </Link>
  </div>
);

const TextBlock = ({ item }: { item: { title: string; description: string; href: string } }) => (
  <Link
    href={item.href}
    className="group flex-1 rounded-xl border border-orange-400 bg-white px-4 py-3 transition-all duration-200 hover:border-orange-500 hover:ring-1 hover:ring-orange-500 hover:shadow-sm"
  >
    <p className="text-[1rem] leading-[1.5715] font-semibold text-primary/90 group-hover:text-primary transition-colors">{item.title}</p>
    <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{item.description}</p>
  </Link>
);

const QuickLinks = ({
  title,
  links,
}: {
  title?: string;
  links: QuickLink[];
}) => (
  <div className="space-y-2">
    {title && (
      <h4 className="text-[1rem] leading-[1.5715] font-medium text-muted-foreground">{title}</h4>
    )}
    <div className="grid gap-1">
      {links.map((link, index) => (
        <Link
          key={index}
          href={link.href}
          className="group flex items-center text-[1rem] leading-[1.5715] hover:text-primary p-1"
          target="_blank"
        >
          <span className="truncate text-[13px]">{link.title}</span>
          <ChevronRight className="h-3 w-3 opacity-0 transition-all group-hover:translate-x-1 group-hover:opacity-100" />
        </Link>
      ))}
    </div>
  </div>
);

// Rendered as-is by both desktop MainNav and TabletNav's scaled panel, so the
// two can never drift apart — there is exactly one copy of this markup.
// h-[350px] below must match PRODUCTS_DEVELOPERS_PANEL_HEIGHT (Tailwind needs
// the literal class, so it can't be interpolated from the constant).
export const ProductsPanelGrid = () => (
  <div className="grid grid-cols-2 gap-4 items-stretch h-[350px]">
    <div className="flex flex-col gap-3">
      <ResponsiveBlock item={productsNav.cardContent[0]} className="flex-1" />
      <ResponsiveBlock item={productsNav.cardContent[3]} className="flex-1" />
    </div>
    <div className="flex flex-col gap-3">
      <ResponsiveBlock item={productsNav.cardContent[2]} className="flex-1" />
      <ResponsiveBlock item={productsNav.cardContent[1]} className="flex-1" />
    </div>
  </div>
);

// Rendered as-is by both desktop MainNav and TabletNav's scaled panel.
// h-[350px] below must match PRODUCTS_DEVELOPERS_PANEL_HEIGHT, same as above.
export const DevelopersPanelGrid = () => (
  <div className="grid grid-cols-3 gap-4 items-stretch">
    <ResponsiveBlock item={developersNav.cardContent[0]} className="h-[350px]" />
    <ResponsiveBlock item={developersNav.cardContent[1]} className="h-[350px]" />
    <div className="flex flex-col h-[350px] gap-4 border-l border-zinc-200 pl-4">
      {developersNav.developerStackedCards.map((card, index) => (
        <InfoCardBlock
          key={index}
          title={card.title}
          subtitle={card.subtitle}
          href={card.href}
          icon={card.icon}
        />
      ))}
    </div>
  </div>
);

export function MainNav() {
  return (
    <NavigationMenu className="hidden md:flex p-1 xl:p-2">
      <NavigationMenuList className="space-x-0.5 xl:space-x-1">
        {/* Product */}
        <NavigationMenuItem>
          <NavigationMenuTrigger className="h-9 px-3 xl:px-4 text-[15px] xl:text-[1rem] xl:leading-[1.5715]">
            Products
          </NavigationMenuTrigger>
          {/* min-w-[850px] + p-4 below must match MEGA_MENU_PANEL_WIDTH (see above) — TabletNav's scale math depends on it. */}
          <NavigationMenuContent className="w-auto min-w-[850px] max-w-[95vw] p-4">
            <ProductsPanelGrid />
          </NavigationMenuContent>
        </NavigationMenuItem>
        {/* Solutions */}
        <NavigationMenuItem value="solutions">
          <NavigationMenuTrigger className="h-9 px-3 xl:px-4 text-[15px] xl:text-[1rem] xl:leading-[1.5715]">
            Solutions
          </NavigationMenuTrigger>
          <NavigationMenuContent className="w-auto min-w-[850px] max-w-[95vw] p-4">
            <div className="grid grid-cols-4 gap-4 items-stretch">
              <div className="col-span-3 flex gap-4 h-[250px]">
                {solutionsNav.cardContent.map(
                  (item, index) => (
                    (
                      <ResponsiveBlock
                        key={index}
                        item={item}
                        className="min-w-0 flex-1"
                        wrapTitle
                      />
                    )
                  )
                )}
              </div>

              <div className="space-y-3 py-2 lg:col-span-1 border-l border-zinc-200 pl-4">
                <p className="text-[1rem] leading-[1.5715] font-medium text-muted-foreground">
                  {solutionsNav.featuredContent.title}
                </p>

                <FeaturedCard
                  content={solutionsNav.featuredContent.featuredCard}
                />

                <QuickLinks
                  title={solutionsNav.featuredContent.quickLinksTitle}
                  links={solutionsNav.featuredContent.links}
                />
              </div>
            </div>
            <div className="mt-3 flex gap-3">
              {productsNav.footerLinks.map((link, i) => (
                <TextBlock key={i} item={link} />
              ))}
            </div>
          </NavigationMenuContent>
        </NavigationMenuItem>
        {/* Developers */}
        <NavigationMenuItem>
          <NavigationMenuTrigger className="h-9 px-3 xl:px-4 text-[15px] xl:text-[1rem] xl:leading-[1.5715]">
            Developers
          </NavigationMenuTrigger>
          {/* min-w-[850px] + p-4 below must match MEGA_MENU_PANEL_WIDTH (see above) — TabletNav's scale math depends on it. */}
          <NavigationMenuContent className="w-auto min-w-[850px] max-w-[95vw] p-4">
            <DevelopersPanelGrid />
          </NavigationMenuContent>
        </NavigationMenuItem>
        {/* Pricing */}
        <NavigationMenuItem>
          <Link
            href="https://keploy.io/pricing"
            className="inline-flex items-center text-black/80 justify-center rounded-xl text-[15px] xl:text-[1rem] xl:leading-[1.5715] font-medium transition-colors hover:text-primary h-9 px-3 xl:px-4 py-2 hover:underline"
          >
            Pricing
          </Link>
        </NavigationMenuItem>
        {/* Resources — hidden in the lg-xl (iPad Pro) range to make room for GitHub
            stars there; back at true desktop (xl, 1280px+). Still reachable via the
            site footer in that range. */}
        <NavigationMenuItem className="hidden xl:block">
          <NavigationMenuTrigger className="h-9 px-3 xl:px-4 text-[15px] xl:text-[1rem] xl:leading-[1.5715]">
            Resources
          </NavigationMenuTrigger>
          <NavigationMenuContent className="w-auto min-w-[850px] max-w-[95vw] p-4">
            <div className="grid grid-cols-3 gap-4 items-stretch">
              <div className="flex flex-col gap-4 h-[350px]">
                <ResponsiveBlock
                  item={resourcesNav.cardContent[0]}
                  className="flex-1"
                />
                <ResponsiveBlock
                  item={resourcesNav.cardContent[1]}
                  className="flex-1"
                />
              </div>
              <ResponsiveBlock
                item={resourcesNav.cardContent[2]}
                className="h-[350px]"
              />
              <div className="flex flex-col h-[350px] gap-4 border-l border-zinc-200 pl-4 py-2">
                {resourcesNav.resourceStackedCards.map((card, index) => (
                  <InfoCardBlock
                    key={index}
                    title={card.title}
                    subtitle={card.subtitle}
                    href={card.href}
                    // badge={card.badge} // Optional: pass badge if defined
                    icon={card.icon}
                    backgroundImage={card.backgroundImage}
                  />
                ))}
              </div>
            </div>
            <div className="mt-3 flex gap-3">
              {resourcesNav.footerLinks.map((link, i) => (
                <TextBlock key={i} item={link} />
              ))}
            </div>
          </NavigationMenuContent>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}
