import { redirect } from "next/navigation";

// The grouped-by-track coverage view now lives on the main scraping page
// as the "By track" view toggle; keep old bookmarks working.
export default function CurrentCoveragePage() {
  redirect("/admin/scraping?view=track");
}
