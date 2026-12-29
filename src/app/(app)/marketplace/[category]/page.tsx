import { notFound } from "next/navigation";
import { marketTab } from "@/lib/marketplace";
import { MarketScreen } from "../screen";

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }) {
  return { title: marketTab((await params).category)?.label ?? "Marketplace" };
}

export default async function MarketCategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const tab = marketTab((await params).category);
  if (!tab) notFound();
  return <MarketScreen slug={tab.slug} />;
}
