import Link from "next/link";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "../ui/navigation-menu";
import {
  ProductsPanelGrid,
  DevelopersPanelGrid,
  MEGA_MENU_PANEL_WIDTH,
  PRODUCTS_DEVELOPERS_PANEL_HEIGHT,
} from "./main-nav";

// ProductsPanelGrid/DevelopersPanelGrid below are the exact same components
// MainNav renders on desktop (single source, see main-nav.tsx) — this just
// wraps them in a CSS transform so the dropdown looks like desktop, only
// smaller, instead of a hand-maintained copy that can drift over time.
// PRODUCTS_DEVELOPERS_PANEL_HEIGHT only fits these two panels — Solutions and
// Resources are differently sized and aren't scaled here, so don't reuse it.
const PANEL_CONTENT_PADDING = 32; // desktop panel's p-4, both sides (border-box)
const PANEL_WIDTH = MEGA_MENU_PANEL_WIDTH;
const PANEL_HEIGHT = PRODUCTS_DEVELOPERS_PANEL_HEIGHT + PANEL_CONTENT_PADDING;
const TABLET_SCALE = 0.72;

const ScaledPanel = ({ children }: { children: React.ReactNode }) => (
  <div
    style={{ width: PANEL_WIDTH * TABLET_SCALE, height: PANEL_HEIGHT * TABLET_SCALE }}
  >
    <div
      className="p-4"
      style={{
        width: PANEL_WIDTH,
        height: PANEL_HEIGHT,
        transform: `scale(${TABLET_SCALE})`,
        transformOrigin: "top left",
      }}
    >
      {children}
    </div>
  </div>
);

// Only Products, Developers and Pricing fit this range (~768-1023px) with
// room to breathe — Solutions and Resources aren't dropped, they stay
// reachable via the hamburger's full menu, which is intentionally kept
// visible across this whole tablet range for exactly that reason.
export function TabletNav() {
  return (
    <NavigationMenu className="p-1">
      <NavigationMenuList className="space-x-0.5">
        {/* Products */}
        <NavigationMenuItem>
          <NavigationMenuTrigger className="h-9 px-2.5 text-[1rem] leading-[1.5715]">
            Products
          </NavigationMenuTrigger>
          <NavigationMenuContent className="p-0">
            <ScaledPanel>
              <ProductsPanelGrid />
            </ScaledPanel>
          </NavigationMenuContent>
        </NavigationMenuItem>
        {/* Developers */}
        <NavigationMenuItem>
          <NavigationMenuTrigger className="h-9 px-2.5 text-[1rem] leading-[1.5715]">
            Developers
          </NavigationMenuTrigger>
          <NavigationMenuContent className="p-0">
            <ScaledPanel>
              <DevelopersPanelGrid />
            </ScaledPanel>
          </NavigationMenuContent>
        </NavigationMenuItem>
        {/* Pricing */}
        <NavigationMenuItem>
          <Link
            href="https://keploy.io/pricing"
            className="inline-flex h-9 items-center justify-center rounded-xl px-2.5 py-2 text-[1rem] leading-[1.5715] font-medium text-black/80 transition-colors hover:text-primary hover:underline"
          >
            Pricing
          </Link>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}
