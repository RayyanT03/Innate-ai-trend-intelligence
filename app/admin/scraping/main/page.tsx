import { redirect } from "next/navigation";

export default function ScrapingMainAliasPage() {
  redirect("/admin/scraping?view=track");
}
