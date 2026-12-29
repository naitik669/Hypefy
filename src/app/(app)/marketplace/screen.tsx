import { PageHeader } from "@/components/ui/PageHeader";
import { MarketBrowse } from "@/components/billing/MarketBrowse";
import { buildItems } from "@/lib/marketplace";
import { loadMarketplace } from "./load";

/**
 * The one Marketplace screen, opened on a tab. The front and each kind's own
 * address (/marketplace/frames) draw this, so an old link still lands on the
 * things it named.
 */
export async function MarketScreen({ slug }: { slug: string }) {
  const { uploadedFrames, prices, ...data } = await loadMarketplace();
  return (
    <>
      {/* contents, so the bar keeps sticking to the page; globals.css puts it
          away on the desktop, which draws its own heading. */}
      <div data-market-bar className="contents">
        <PageHeader title="Marketplace" showBack />
      </div>
      <MarketBrowse items={buildItems(prices, uploadedFrames)} start={slug} {...data} />
    </>
  );
}
